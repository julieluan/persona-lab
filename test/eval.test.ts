import { describe, it, expect } from 'vitest';
import {
  scoreAntiGeneric,
  scoreFidelity,
  testRetestConsistency,
  scoreRealness,
  score2AFC,
  jaccardSimilarity,
  type QuestionItem,
  type AnswerSet,
} from '../src/eval.js';

const items: QuestionItem[] = [
  { id: 'q1', type: 'mcq', prompt: '会买吗?', options: ['会', '不会'] },
  { id: 'q2', type: 'mcq', prompt: '价格敏感?', options: ['是', '否'] },
  { id: 'q3', type: 'mcq', prompt: '会推荐?', options: ['会', '不会'] },
  { id: 'q4', type: 'fill', prompt: '一句话评价' },
];

describe('eval — axis A: anti-genericness (the 17% metric, lower better)', () => {
  it('counts the fraction of answers identical to the generic AI', () => {
    const persona: AnswerSet = { q1: '不会', q2: '是', q3: '不会', q4: '太麻烦' };
    const generic: AnswerSet = { q1: '会', q2: '否', q3: '会', q4: '这是一个不错的产品' };
    // all 4 differ -> overlap 0 (maximally individuated)
    expect(scoreAntiGeneric(persona, generic, items).genericOverlap).toBe(0);

    // a one-line auto-distill that half-matches generic -> ~0.5 (the "50%" worse method)
    const lazy: AnswerSet = { q1: '会', q2: '否', q3: '不会', q4: '太麻烦' };
    expect(scoreAntiGeneric(lazy, generic, items).genericOverlap).toBeCloseTo(0.5, 5);
  });
});

describe('eval — axis B: fidelity to the real person (normalized by test-retest)', () => {
  it('matches against ground truth and normalizes by the ceiling', () => {
    const persona: AnswerSet = { q1: '不会', q2: '是', q3: '会', q4: 'x' };
    const real: AnswerSet = { q1: '不会', q2: '是', q3: '不会', q4: 'x' }; // 3/4 match = 0.75
    const r = scoreFidelity(persona, real, items, { testRetest: 0.81 });
    expect(r.match).toBeCloseTo(0.75, 5);
    expect(r.normalized).toBeCloseTo(0.75 / 0.81, 5);
  });

  it('test-retest consistency is the ceiling (a person vs themselves)', () => {
    const s1: AnswerSet = { q1: '会', q2: '是', q3: '会', q4: 'a' };
    const s2: AnswerSet = { q1: '会', q2: '否', q3: '会', q4: 'a' }; // 3/4
    expect(testRetestConsistency(s1, s2, items)).toBeCloseTo(0.75, 5);
  });
});

describe('eval — axis C: human discrimination (Turing, <=0.65 passes)', () => {
  it('passes when discriminators are near chance', () => {
    const trials = [
      { guessedAI: true, wasAI: false },
      { guessedAI: false, wasAI: true },
      { guessedAI: false, wasAI: false },
      { guessedAI: true, wasAI: true },
    ];
    const r = scoreRealness(trials); // 2/4 correct = 0.5
    expect(r.accuracy).toBe(0.5);
    expect(r.passes).toBe(true);
  });

  it('fails when discriminators reliably spot the AI', () => {
    const trials = Array.from({ length: 10 }, () => ({ guessedAI: true, wasAI: true }));
    const r = scoreRealness(trials); // accuracy 1.0
    expect(r.passes).toBe(false);
  });
});

describe('eval — item 2AFC (the放行 gate, decision 3)', () => {
  it('passes when forced-choice discriminators are at chance (fooled)', () => {
    const r = score2AFC([{ pickedReal: true }, { pickedReal: false }, { pickedReal: false }, { pickedReal: true }]);
    expect(r.accuracy).toBe(0.5);
    expect(r.passes).toBe(true);
  });

  it('fails when discriminators reliably finger the real human', () => {
    expect(score2AFC(Array.from({ length: 10 }, () => ({ pickedReal: true }))).passes).toBe(false);
  });
});

describe('eval — similarity helpers', () => {
  it('jaccard gives partial credit on overlapping fill answers', () => {
    expect(jaccardSimilarity('省时间 很好', '省时间 不错')).toBeGreaterThan(0);
    expect(jaccardSimilarity('完全一样', '完全一样')).toBe(1);
  });
});
