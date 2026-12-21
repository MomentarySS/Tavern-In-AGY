import { describe, expect, it } from 'vitest';
import { BUILTIN_PADDING_CORPUS } from '../src/core/prompt-padding-corpus.js';

describe('BUILTIN_PADDING_CORPUS', () => {
  it('ships a non-empty corpus of well-formed entries', () => {
    expect(Array.isArray(BUILTIN_PADDING_CORPUS)).toBe(true);
    expect(BUILTIN_PADDING_CORPUS.length).toBeGreaterThanOrEqual(6);
    for (const entry of BUILTIN_PADDING_CORPUS) {
      expect(typeof entry.id).toBe('string');
      expect(entry.id).toMatch(/^builtin-/);
      expect(typeof entry.title).toBe('string');
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(typeof entry.content).toBe('string');
    }
  });

  it('has unique ids and titles with substantial, clean content', () => {
    const ids = BUILTIN_PADDING_CORPUS.map((e) => e.id);
    const titles = BUILTIN_PADDING_CORPUS.map((e) => e.title);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);

    const contents = new Set(BUILTIN_PADDING_CORPUS.map((e) => e.content));
    expect(contents.size).toBe(BUILTIN_PADDING_CORPUS.length);

    let totalBytes = 0;
    for (const entry of BUILTIN_PADDING_CORPUS) {
      expect(entry.content.length).toBeGreaterThan(1000);
      expect(entry.content).not.toMatch(/\u0000/);
      totalBytes += Buffer.byteLength(entry.content, 'utf8');
    }
    // Calibration padding must be sizable but never blow up a prompt on its own.
    expect(totalBytes).toBeGreaterThan(10_000);
    expect(totalBytes).toBeLessThan(500_000);
  });

  it('mixes CJK and English corpus material so prefix calibration works for both scripts', () => {
    const all = BUILTIN_PADDING_CORPUS.map((e) => e.content).join('');
    expect(/[\u4e00-\u9fff]/.test(all)).toBe(true);
    expect(/[A-Za-z]{3,}/.test(all)).toBe(true);
  });
});
