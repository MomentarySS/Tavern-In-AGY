import { describe, expect, it } from 'vitest';
import {
  buildMvuStatusSections,
  foldShortScalarBadges,
  formatMvuScalar,
  formatMvuSectionsAsMarkdown,
  sanitizeMvuStatDataForDisplay,
} from '../src/core/mvu-status-formatter.js';

describe('formatMvuScalar', () => {
  it('maps nullish / boolean / number / string values to display text', () => {
    expect(formatMvuScalar(null)).toBe('无');
    expect(formatMvuScalar(undefined)).toBe('无');
    expect(formatMvuScalar(true)).toBe('是');
    expect(formatMvuScalar(false)).toBe('否');
    expect(formatMvuScalar(42)).toBe('42');
  });

  it('renders non-finite numbers as 无 and trims strings with an empty fallback', () => {
    expect(formatMvuScalar(Number.NaN)).toBe('无');
    expect(formatMvuScalar(Number.POSITIVE_INFINITY)).toBe('无');
    expect(formatMvuScalar('  平静  ')).toBe('平静');
    expect(formatMvuScalar('')).toBe('（空）');
    expect(formatMvuScalar('   ')).toBe('（空）');
  });

  it('falls back to JSON for non-scalar values', () => {
    expect(formatMvuScalar({ a: 1 })).toBe('{"a":1}');
  });
});

describe('foldShortScalarBadges', () => {
  it('pairs Chinese 本次/累计 and 当前/最大 suffixes into compact badges', () => {
    expect(foldShortScalarBadges([['好感_本次', 5], ['好感_累计', 100]])).toBe('`好感 5/100`');
    expect(foldShortScalarBadges([['体力_当前', 50], ['体力_最大', 100]])).toBe('`体力 50/100`');
  });

  it('pairs English current/max case-insensitively', () => {
    expect(foldShortScalarBadges([['hp_current', 10], ['HP_MAX', 99]])).toBe('`hp 10/99`');
  });

  it('keeps unpaired scalars as their own badge and joins with a separator', () => {
    expect(foldShortScalarBadges([['金币_本次', 1], ['金币_累计', 9], ['等级', 5]])).toBe(
      '`金币 1/9` · `等级 5`',
    );
  });

  it('drops code ticks when disabled and escapes backticks inside values', () => {
    expect(foldShortScalarBadges([['等级', 3]], false)).toBe('等级 3');
    expect(foldShortScalarBadges([['名字', 'a`b']])).toBe('`名字 a\'b`');
  });
});

describe('sanitizeMvuStatDataForDisplay', () => {
  it('returns an empty object for nullish or non-object input', () => {
    expect(sanitizeMvuStatDataForDisplay(null)).toEqual({});
    expect(sanitizeMvuStatDataForDisplay(undefined)).toEqual({});
    expect(sanitizeMvuStatDataForDisplay('nope' as unknown as Record<string, unknown>)).toEqual({});
  });

  it('strips $meta, $__META_EXTENSIBLE__$ sentinels, and $/_ keys at any depth', () => {
    const out = sanitizeMvuStatDataForDisplay({
      $meta: { schema: 'x' },
      可见: 1,
      _: 'internal',
      $secret: 'hidden',
      嵌套: { $meta: 1, $arrayMeta: true, 保底: 'ok' },
      列表: ['$__META_EXTENSIBLE__$', 'first'],
    });
    expect(out).toEqual({
      可见: 1,
      嵌套: { 保底: 'ok' },
      列表: ['first'],
    });
  });

  it('drops a stale {{user}}/{{char}} key when the resolved sibling already exists', () => {
    const out = sanitizeMvuStatDataForDisplay(
      { '{{user}}': '旧称呼', '小明': '新称呼', '{{char}}': '旧角色', '守灯人': '新角色' },
      { userName: '小明', charName: '守灯人' },
    );
    expect(out).toEqual({ 小明: '新称呼', 守灯人: '新角色' });
  });

  it('renames {{user}}/{{char}} keys cleanly when no resolved sibling exists', () => {
    const out = sanitizeMvuStatDataForDisplay(
      { '{{ User }}': '称呼', '{{ char }}': '角色' },
      { userName: '小明', charName: '守灯人' },
    );
    expect(out).toEqual({ 小明: '称呼', 守灯人: '角色' });
  });

  it('walks nested objects and arrays for template-key cleanup', () => {
    const out = sanitizeMvuStatDataForDisplay(
      { 在场: [{ '{{char}}': 1 }, { 正常: 2 }] },
      { charName: '守灯人' },
    );
    expect(out).toEqual({ 在场: [{ 守灯人: 1 }, { 正常: 2 }] });
  });
});

describe('buildMvuStatusSections', () => {
  it('returns no sections for empty or nullish stat data', () => {
    expect(buildMvuStatusSections(null)).toEqual([]);
    expect(buildMvuStatusSections({})).toEqual([]);
    expect(buildMvuStatusSections({ $meta: { only: 'internal' } })).toEqual([]);
  });

  it('collects loose root scalars into a leading 基础变量 section', () => {
    const sections = buildMvuStatusSections({ 位置: '渡口', 时间: '深夜' });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.title).toBe('基础变量');
    expect(sections[0]?.lines).toEqual(['- `位置 渡口` · `时间 深夜`']);
  });

  it('folds paired metrics into badges and keeps description keys as prose', () => {
    const sections = buildMvuStatusSections({
      好感度: {
        好感_本次: 5,
        好感_累计: 100,
        描述: '她低头不语，指腹摩挲杯沿。',
      },
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.title).toBe('好感度');
    expect(sections[0]?.lines[0]).toBe('- `好感 5/100`');
    expect(sections[0]?.lines[1]).toBe('- **描述**：她低头不语，指腹摩挲杯沿。');
  });

  it('promotes sub-objects worth their own section and inlines all-short children', () => {
    const sections = buildMvuStatusSections({
      在场人物: {
        守灯人: { 心情: '平静', 装备: { 灯: '在手上' } },
      },
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.title).toBe('在场人物 · 守灯人');
    expect(sections[0]?.lines).toEqual(['- **心情**：平静', '- **装备**：`灯 在手上`']);
  });

  it('resolves {{user}}/{{char}} keys via the format options', () => {
    const sections = buildMvuStatusSections(
      { '{{user}}': '旧称呼', '{{char}}': { 心情: '平静' } },
      { userName: '小明', charName: '守灯人' },
    );
    const titles = sections.map((s) => s.title);
    // a renamed loose scalar lands in the leading 基础变量 section, not its own section
    expect(titles).toContain('基础变量');
    expect(titles).toContain('守灯人');
    expect(titles).not.toContain('{{user}}');
    expect(titles).not.toContain('{{char}}');
    const looseLines = sections.find((s) => s.title === '基础变量')?.lines ?? [];
    expect(looseLines.join('\n')).toContain('**小明**：旧称呼');
  });

  it('supports a shallow maxDepth without throwing on deep trees', () => {
    const sections = buildMvuStatusSections(
      { a: { b: { c: { 心情: '很深' } } } },
      { maxDepth: 1 },
    );
    expect(sections.length).toBeGreaterThanOrEqual(1);
    const flat = sections.flatMap((s) => s.lines).join('\n');
    expect(flat).toContain('心情');
  });
});

describe('formatMvuSectionsAsMarkdown', () => {
  it('returns an empty string for no sections', () => {
    expect(formatMvuSectionsAsMarkdown([])).toBe('');
  });

  it('renders section titles as bold headings with an optional heading line', () => {
    const md = formatMvuSectionsAsMarkdown(
      [
        { title: '基础变量', lines: ['- `位置 渡口`'] },
        { title: '好感度', lines: ['- **描述**：平静'] },
      ],
      { heading: '当前状态' },
    );
    expect(md).toBe(
      ['当前状态', '', '**▸ 基础变量**', '- `位置 渡口`', '', '**▸ 好感度**', '- **描述**：平静'].join('\n'),
    );
  });
});
