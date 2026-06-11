import { describe, it, expect } from 'vitest';
import {
  buildDistillInterviewerPrompt,
  buildExtractionPrompt,
  buildAnchoredQuestionsPrompt,
} from '../src/distill.js';

// Contract tests: the research-derived techniques must actually be IN the prompt
// (same lesson as P0 — a technique we "learned" but never wired is worth zero).
describe('distill interviewer prompt (anti-perfunctory, research-hardened)', () => {
  const p = buildDistillInterviewerPrompt();

  it('opens with no-judgment + AI identity + skip rights (Lucas 2014)', () => {
    expect(p).toMatch(/你是 AI/);
    expect(p).toMatch(/跳过/);
    expect(p).toMatch(/没有"正确答案"/);
  });

  it('uses the two-step decide loop + 1-question-2-reflections (Stanford / MI)', () => {
    expect(p).toMatch(/学习目标/);
    expect(p).toMatch(/追问】还是【推进/);
    expect(p).toMatch(/一问配两反映/);
  });

  it('demands behavioural questions and normalization framing (CIT / AVP)', () => {
    expect(p).toMatch(/上次你主动熬夜/); // the live example
    expect(p).toMatch(/有些人说 X，也有些人说 Y/);
  });

  it('has the three-step "没有/还好" recovery — never repeat the question (Jager)', () => {
    expect(p).toMatch(/绝不重复原题/);
    expect(p).toMatch(/降粒度/);
    expect(p).toMatch(/候选答案脚手架/);
    expect(p).toMatch(/量尺/);
    expect(p).toMatch(/不超过 3 轮/);
  });

  it('treats perfunctory answering itself as data (resistance is information)', () => {
    expect(p).toMatch(/敷衍即数据/);
  });

  it('keeps the register + verbatim + top-down ordering rules', () => {
    expect(p).toMatch(/to_human 暖档/);
    expect(p).toMatch(/VERBATIM/);
    expect(p).toMatch(/情绪根/);
  });

  // learned live: an anchored question aimed at the wound on round one made the
  // subject shut the whole interview down on the spot.
  it('gates wound/emotion questions: consent first, always late, re-warm每个session', () => {
    expect(p).toMatch(/伤口必须前置同意/);
    expect(p).toMatch(/绝不开场/);
    expect(p).toMatch(/重新热身/);
  });
});

describe('anchored questions prompt (锚定 + 对撞)', () => {
  const p = buildAnchoredQuestionsPrompt('微信聊天记录 + 两份问卷答案');

  it('mines anchored questions pinned to verbatim quotes', () => {
    expect(p).toMatch(/锚定题/);
    expect(p).toMatch(/VERBATIM/);
    expect(p).toContain('微信聊天记录 + 两份问卷答案');
  });

  it('builds value-collision questions incl. the red-lines digger', () => {
    expect(p).toMatch(/对撞题/);
    expect(p).toMatch(/仍不松口/);
  });

  it('forbids anchoring on wounds — behaviour/decision moments only', () => {
    expect(p).toMatch(/只准锚行为\/决策瞬间/);
    expect(p).toMatch(/锚在伤口上/);
  });

  it('outputs evidence usable as causal_spine refs', () => {
    expect(p).toMatch(/evidence_refs/);
  });
});

describe('extraction prompt records non-response as data', () => {
  it('mentions 敷衍即数据 routing into behavioralAnchors', () => {
    expect(buildExtractionPrompt()).toMatch(/敷衍即数据/);
  });

  it('demands why_chains (full laddered reasoning paths) in both prompts', () => {
    expect(buildExtractionPrompt()).toMatch(/why_chains/);
    expect(buildDistillInterviewerPrompt()).toMatch(/采链/);
  });
});
