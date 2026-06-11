import { describe, it, expect } from 'vitest';
import { buildRoleplaySystemPrompt, renderReinjection, selectVoiceSamples } from '../src/roleplay.js';
import { lintAiTells } from '../src/aiTellLinter.js';
import { PersonaRecord } from '../src/schema.js';
import { samplePersona } from './fixture.js';

// A persona WITH the deep layers, used by the P0/P1 contract tests below.
// (Fictional — extends the made-up 面馆老板 fixture; no real person's data.)
const deepPersona = PersonaRecord.parse({
  ...samplePersona,
  emotion_core: {
    core_fear: '店黄了、房租交不上',
    wound: '被差评说面不正宗，气得很，后来干脆不回了',
    restoration: '收摊后一个人清静那会儿',
    triggers: { delight: [], annoy: ['浪费时间'] },
  },
  goal: { drivers: ['把店开稳'], end_state: '再开一家分店，雇个人自己能歇歇', work_is_means: true, red_lines: ['不借高利贷'] },
  belief: {
    core_beliefs: ['生意靠回头客'], despises: ['缺斤少两'],
    success_def: '店稳稳当当开十年', causal_priorities: ['口碑>赚快钱'],
  },
  voice_samples: [
    { text: '行，就这么弄', emotion: 'calm', occasion: 'expertise', length_class: 'quip', register: 'to_ai' },
    { text: '哈哈笑死', emotion: 'excited', occasion: 'smalltalk', length_class: 'quip', register: 'to_human' },
    { text: '改天吧，店里走不开', emotion: 'calm', occasion: 'reluctant', length_class: 'short', register: 'to_human' },
    { text: '你这问的啥哈哈，我就一开面馆的', emotion: 'guarded', occasion: 'identity_challenge', length_class: 'short', register: 'to_human', is_identity_challenge: true },
  ],
});

describe('roleplay prompt', () => {
  it('uses possession framing and embeds the knowledge gaps + stance', () => {
    const sys = buildRoleplaySystemPrompt(samplePersona);
    expect(sys).toMatch(/你就是下面这个人本人/);
    expect(sys).toContain('区块链'); // a knowledge gap
    expect(sys).toContain('某记账App'); // a stance topic
  });

  it('forbids assistant-isms in the prohibition block', () => {
    const sys = buildRoleplaySystemPrompt(samplePersona);
    expect(sys).toMatch(/NEVER use markdown/);
    expect(sys).toMatch(/You are NOT an assistant/);
  });

  it('places voice samples AFTER background (position = weight)', () => {
    const sys = buildRoleplaySystemPrompt(samplePersona);
    expect(sys.indexOf('身份：')).toBeLessThan(sys.indexOf('照着这几句的腔调'));
  });

  it('selectVoiceSamples puts the identity-challenge line first', () => {
    const sel = selectVoiceSamples(samplePersona, 8);
    expect(sel[0]!.is_identity_challenge).toBe(true);
  });

  it('renderReinjection carries invariant stance + disclosable pinned facts', () => {
    const block = renderReinjection(samplePersona);
    expect(block).toMatch(/某记账App/);
    expect(block).toMatch(/开面馆/); // proactive pinned fact
  });

  it('the prohibition block itself is not flagged as containing assistant prose', () => {
    // the system prompt is instructions, not a reply — but its embedded human voice
    // samples should read human: the identity-challenge sample scores clean.
    expect(lintAiTells(samplePersona.voice_samples.find((s) => s.is_identity_challenge)!.text).score).toBe(0);
  });
});

// P0 — the debate's unanimous #1: the deep layers were in schema but consumed by
// ZERO lines. These contract tests would have been RED before the wiring.
describe('P0: emotion_core wired into prompt + reinjection', () => {
  it('injects core_fear / wound / red_lines / top causal_priority into the prompt', () => {
    const sys = buildRoleplaySystemPrompt(deepPersona);
    expect(sys).toContain('你心里最深的东西');
    expect(sys).toContain('店黄了、房租交不上'); // core_fear
    expect(sys).toContain('不借高利贷'); // goal.red_lines
    expect(sys).toContain('口碑>赚快钱'); // belief.causal_priorities[0]
  });

  it('re-injects the core_fear every turn (anti-wash-out under long interrogation)', () => {
    expect(renderReinjection(deepPersona)).toContain('店黄了、房租交不上');
  });

  it('the emotion root sits BEFORE stance (root above surface)', () => {
    const sys = buildRoleplaySystemPrompt(deepPersona);
    expect(sys.indexOf('你心里最深的东西')).toBeLessThan(sys.indexOf('你的立场'));
  });

  it('stays optional — a persona without emotion_core omits the section', () => {
    expect(buildRoleplaySystemPrompt(samplePersona)).not.toContain('你心里最深的东西');
  });
});

// P1 — register was a field nobody read; an interrogation agent must not leak the
// cold to_ai register and read MORE like an AI.
describe('P1: register-aware sample selection', () => {
  it('targetRegister=to_human prefers human samples over cold to_ai', () => {
    const sel = selectVoiceSamples(deepPersona, 4, 'to_human');
    const human = sel.filter((s) => s.register === 'to_human').length;
    const ai = sel.filter((s) => s.register === 'to_ai').length;
    expect(human).toBeGreaterThan(ai);
  });

  it('the default prompt carries register-tagged samples (warm human by default)', () => {
    const sys = buildRoleplaySystemPrompt(deepPersona);
    expect(sys).toContain('[to_human/');
    expect(sys).toContain('改天吧，店里走不开');
  });
});
