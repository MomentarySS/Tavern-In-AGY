import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StoryLogStore, estimateContextTokens } from '../src/core/story-log.js';
import {
  computeLeaseContentKey,
  computeServedFloorsHash,
} from '../src/core/writer-lease.js';
import { scanLorebooks } from '../src/core/lorebook-engine.js';
import type { CharacterCard, Lorebook, LorebookEntry, StoryTurn } from '../src/core/types.js';

/**
 * Long-run soak gate: a synthetic 500-floor archive exercising the paths that only
 * break after hours of real play — the 150k context budget fill, lease fingerprints,
 * worldbook scan + cooldown dedup, and rollback/append costs at scale.
 *
 * Duration ceilings here are deliberately generous (10x-ish of measured cost): the
 * point is to fail loudly on O(n²) regressions, not to micro-benchmark.
 */

const FLOOR_COUNT = 500;
const STORY_KEY = 'soak-main';
const ROLLBACK_KEY = 'soak-rollback';
const APPEND_KEY = 'soak-append';

const SENTENCES = [
  '守灯人把油芯拨亮半寸，火光在潮湿的木墙上晃出细碎的影。',
  '渡口的雾从水面一层层推上来，把远处的桅杆压成灰色的竖线。',
  '主角数着甲板上的缆绳结，把新得的碎片和旧账本对了一遍又一遍。',
  '猫从酒馆后窗跳上货箱，尾巴扫落了半张未写完的航行图。',
  '有人低声提起北岸的交易会，说今年去的人比往年少了三成。',
  '钟楼的报时声穿过窄巷，惊起檐下一排打盹的海鸟。',
];

function buildNarrative(index: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 16; i++) {
    parts.push(`[第${index}幕·${i + 1}] ${SENTENCES[(index + i) % SENTENCES.length]}`);
  }
  parts.push(`他把线索${index}号碎片的断口对着灯照了照，边缘的刻痕像是某种简写。`);
  return parts.join('');
}

function buildSoakTurn(index: number): StoryTurn {
  const turn: StoryTurn = {
    turnId: `soak-turn-${index}`,
    index,
    userMessage: `主人压低声音，把第${index}枚碎片推到桌沿："线索${index}……你觉得呢？"`,
    narrative: buildNarrative(index),
    memorySummary: `第${index}轮：主角核对线索${index}的来源，守灯人提醒渡口的船期改到了清晨。`,
    createdAt: new Date(1700000000000 + index * 60_000).toISOString(),
  };
  if (index % 10 === 0) {
    turn.statData = { hp: 100, gold: index, location: '渡口', notes: '未 '.repeat(400) };
  }
  return turn;
}

function makeEntry(index: number, opts?: Partial<LorebookEntry>): LorebookEntry {
  return {
    uid: String(index),
    keys: [`线索${index}`],
    secondaryKeys: [],
    selective: false,
    selectiveLogic: 0,
    constant: false,
    content: `线索${index}号的原始记录：某个雨夜在北岸灯塔下誊抄的残页，重复了一遍又一遍的内容 ${index}。`,
    comment: `entry ${index}`,
    enabled: true,
    order: 1000 - (index % 100),
    position: 'in_chat',
    ...opts,
  };
}

function makeBook(entries: LorebookEntry[]): Lorebook {
  return {
    id: 'soak-book',
    name: 'soak lorebook',
    scanDepth: 12,
    tokenBudget: 2048,
    recursiveScanning: false,
    maxRecursionSteps: 1,
    entries,
    importedAt: '2026-12-21T00:00:00.000Z',
  };
}

function makeCard(): CharacterCard {
  return {
    id: 'card-soak',
    name: '守灯人',
    description: '渡口灯塔的看守者，说话慢，记账快，欠着旧船东一笔说不清的债。',
    personality: '谨慎、念旧、对碎片有近乎偏执的保护欲。',
    scenario: '雾季的渡口小镇，主角带着不断出现的碎片找上门。',
    firstMessage: buildNarrative(0),
    messageExample: '',
    systemPrompt: '',
    postHistoryInstructions: '',
    alternateGreetings: [],
  } as CharacterCard;
}

let dataDir: string;
let store: StoryLogStore;
let turns: StoryTurn[];

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tavern-soak-'));
  store = new StoryLogStore(dataDir);
  turns = Array.from({ length: FLOOR_COUNT }, (_, i) => buildSoakTurn(i + 1));
  const body = turns.map((t) => JSON.stringify(t)).join('\n') + '\n';
  const mainPath = path.join(dataDir, 'stories', `${STORY_KEY}.jsonl`);
  fs.mkdirSync(path.dirname(mainPath), { recursive: true });
  fs.writeFileSync(mainPath, body, 'utf8');
  fs.copyFileSync(mainPath, path.join(dataDir, 'stories', `${ROLLBACK_KEY}.jsonl`));
  fs.copyFileSync(mainPath, path.join(dataDir, 'stories', `${APPEND_KEY}.jsonl`));
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('soak: 500-floor archive integrity', () => {
  it('reads back 500 contiguous floors within the time ceiling', () => {
    const t0 = performance.now();
    const read = store.readTurns(STORY_KEY);
    const elapsed = performance.now() - t0;
    expect(read).toHaveLength(FLOOR_COUNT);
    expect(read[0]?.index).toBe(1);
    expect(read[FLOOR_COUNT - 1]?.index).toBe(FLOOR_COUNT);
    expect(new Set(read.map((t) => t.turnId)).size).toBe(FLOOR_COUNT);
    expect(store.countTurns(STORY_KEY)).toBe(FLOOR_COUNT);
    expect(elapsed).toBeLessThan(2000);
  });

  it('lists the slot with the correct turn count', () => {
    const slots = store.listSlots(STORY_KEY);
    expect(slots).toHaveLength(1);
    expect(slots[0]?.turnCount).toBe(FLOOR_COUNT);
    expect(slots[0]?.label).toContain('500');
  });
});

describe('soak: 150k context budget at 500 floors', () => {
  it('standard resume fills newest-first within 150k tokens / 480k bytes', () => {
    const t0 = performance.now();
    const out = store.formatForForkResume(turns, '守灯人', '主人');
    const elapsed = performance.now() - t0;
    expect(out).toBeTruthy();
    expect(estimateContextTokens(out)).toBeLessThanOrEqual(150_500);
    expect(Buffer.byteLength(out, 'utf8')).toBeLessThanOrEqual(480_500);
    expect(out).toContain('[Resumed Story Branch');
    expect(out).toContain('### Turn 500 (守灯人)');
    expect(out).not.toContain('[Earlier Story Memory');
    // newest-first: the oldest floors are the ones dropped as the budget saturates
    expect(out).not.toContain('### Turn 1 (');
    expect(elapsed).toBeLessThan(10_000);
  });

  it('respects a tight token budget override', () => {
    const out = store.formatForForkResume(turns, '守灯人', '主人', { maxContextTokens: 20_000 });
    expect(out).toBeTruthy();
    expect(estimateContextTokens(out)).toBeLessThanOrEqual(20_500);
    expect(out).toContain('### Turn 500 (守灯人)');
    expect(out).not.toContain('### Turn 300 (');
  });

  it('respects a tight byte budget override', () => {
    const out = store.formatForForkResume(turns, '守灯人', '主人', { maxContextBytes: 30_000 });
    expect(out).toBeTruthy();
    expect(Buffer.byteLength(out, 'utf8')).toBeLessThanOrEqual(31_000);
    expect(out).toContain('### Turn 500 (守灯人)');
  });

  it('memory mode condenses floors outside the 10-floor window and keeps the budget', () => {
    const t0 = performance.now();
    const out = store.formatForForkResume(turns, '守灯人', '主人', {
      memoryPlugin: { enabled: true, recentFullFloors: 10, summaryLengthHint: 200 },
    });
    const elapsed = performance.now() - t0;
    expect(out).toContain('495 Turns Condensed');
    expect(out).toContain('Turns #1–#495');
    // one condensed line per turn outside the window
    const condensedLines = out.match(/^- \[Turn #/gm) ?? [];
    expect(condensedLines).toHaveLength(495);
    // the latest 5 turns (10 floors: user + AI) stay in full prose
    expect(out).toContain('[Recent Story History · Latest 10 Floors in Full Prose]');
    expect(out).toContain('### Turn 500 (守灯人)');
    expect(out).toContain('### Turn 496 (守灯人)');
    expect(out).not.toContain('### Turn 495 (守灯人)');
    expect(estimateContextTokens(out)).toBeLessThanOrEqual(150_500);
    expect(elapsed).toBeLessThan(10_000);
  });
});

describe('soak: lease fingerprints over a long run', () => {
  it('served-floors hash ignores floors appended beyond the served window', () => {
    const h1 = computeServedFloorsHash(turns, FLOOR_COUNT);
    const withNewFloor = [...turns, buildSoakTurn(FLOOR_COUNT + 1)];
    expect(computeServedFloorsHash(withNewFloor, FLOOR_COUNT)).toBe(h1);
    expect(computeServedFloorsHash(withNewFloor, FLOOR_COUNT + 1)).not.toBe(h1);
  });

  it('editing a served floor invalidates the hash (retires the lease)', () => {
    const h1 = computeServedFloorsHash(turns, FLOOR_COUNT);
    const edited = turns.map((t, i) =>
      i === 249 ? { ...t, narrative: `${t.narrative}被悄悄改写了。` } : t,
    );
    expect(computeServedFloorsHash(edited, FLOOR_COUNT)).not.toBe(h1);
  });

  it('served-floors hashing stays cheap at 500 floors', () => {
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) computeServedFloorsHash(turns, FLOOR_COUNT);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it('content key is stable across calls and only moves when static content changes', () => {
    const card = makeCard();
    const lorebooks = [makeBook([makeEntry(1), makeEntry(2)])];
    const k1 = computeLeaseContentKey({ card, preset: null, lorebooks });
    expect(computeLeaseContentKey({ card, preset: null, lorebooks })).toBe(k1);

    const editedCard = { ...card, description: `${card.description}新加了一句话。` };
    expect(computeLeaseContentKey({ card: editedCard, preset: null, lorebooks })).not.toBe(k1);

    const editedBook = makeBook([makeEntry(1), { ...makeEntry(2), content: '内容被重写了。' }]);
    expect(computeLeaseContentKey({ card, preset: null, lorebooks: [editedBook] })).not.toBe(k1);
  });
});

describe('soak: worldbook scan + cooldown at 500-floor scale', () => {
  // keyed on 线索201..线索500 so the last-6-turn buffer (线索495..线索500) hits real entries
  const greenEntries = Array.from({ length: 300 }, (_, i) => makeEntry(i + 201));
  const constantEntries = Array.from({ length: 20 }, (_, i) =>
    makeEntry(1000 + i, {
      uid: String(1000 + i),
      constant: true,
      keys: [],
      position: i % 2 === 0 ? 'before_char' : 'after_char',
      content: `常驻设定 ${i}：渡口地理与人物的背景说明，长局中每轮都在注入。`,
    }),
  );
  const book = makeBook([...greenEntries, ...constantEntries]);
  // last 6 turns as the scan buffer — keys 线索495..线索500 are present
  const recentMessages = () => turns.slice(-6).flatMap((t) => [t.userMessage ?? '', t.narrative]);

  it('matches only the buffered entries within the time ceiling', () => {
    const t0 = performance.now();
    const result = scanLorebooks([book], {
      recentMessages: recentMessages(),
      currentTurn: FLOOR_COUNT,
      cooldownTurns: 0,
      injectedLorebookTurns: {},
    });
    const elapsed = performance.now() - t0;
    const matchedUids = new Set(result.triggered.map((t) => t.entry.uid));
    expect([...matchedUids].sort()).toEqual(['495', '496', '497', '498', '499', '500']);
    expect(result.constantBefore).toHaveLength(10);
    expect(result.constantAfter).toHaveLength(10);
    expect(elapsed).toBeLessThan(3000);
  });

  it('cooldown dedup suppresses a recently injected entry and re-admits it after expiry', () => {
    const injected = { 'soak-book:495': 495 };
    const suppressed = scanLorebooks([book], {
      recentMessages: recentMessages(),
      currentTurn: FLOOR_COUNT,
      cooldownTurns: 10,
      injectedLorebookTurns: injected,
    });
    expect(suppressed.skippedByCooldown).toEqual(['soak-book:495']);
    expect(suppressed.triggered.map((t) => t.entry.uid).sort()).toEqual([
      '496', '497', '498', '499', '500',
    ]);

    const expired = scanLorebooks([book], {
      recentMessages: recentMessages(),
      currentTurn: 506,
      cooldownTurns: 10,
      injectedLorebookTurns: injected,
    });
    expect(expired.skippedByCooldown).toEqual([]);
    expect(expired.triggered.some((t) => t.entry.uid === '495')).toBe(true);
  });

  it('token budget truncates lower-order entries without breaking the result', () => {
    const result = scanLorebooks([book], {
      recentMessages: recentMessages(),
      currentTurn: FLOOR_COUNT,
      cooldownTurns: 0,
      injectedLorebookTurns: {},
      tokenBudgetOverride: 25,
    });
    expect(result.triggered.length).toBeGreaterThanOrEqual(1);
    expect(result.triggered.length).toBeLessThan(6);
    expect(result.estimatedTokens).toBeLessThanOrEqual(40);
  });
});

describe('soak: rollback and append costs at 500 floors', () => {
  it('rolls back to floor 490 with a contiguous reindex', () => {
    const t0 = performance.now();
    const kept = store.rollbackToTurn(ROLLBACK_KEY, 'soak-turn-490', true);
    const elapsed = performance.now() - t0;
    expect(kept).toHaveLength(490);
    expect(kept[489]?.index).toBe(490);
    expect(store.countTurns(ROLLBACK_KEY)).toBe(490);
    const resumed = store.formatForForkResume(kept, '守灯人', '主人');
    expect(resumed).toContain('### Turn 490 (守灯人)');
    expect(resumed).not.toContain('### Turn 491 (');
    expect(elapsed).toBeLessThan(5000);
  });

  it('appending one floor to a 500-floor archive stays inside the time ceiling', () => {
    const t0 = performance.now();
    store.appendTurn(APPEND_KEY, {
      userMessage: '主人推来第501枚碎片。',
      narrative: buildNarrative(501),
      memorySummary: '第501轮：新的一夜开始。',
      createdAt: new Date(1700000000000 + 501 * 60_000).toISOString(),
    });
    const elapsed = performance.now() - t0;
    expect(store.countTurns(APPEND_KEY)).toBe(501);
    const read = store.readTurns(APPEND_KEY);
    expect(read[500]?.index).toBe(501);
    expect(elapsed).toBeLessThan(2000);
  });
});
