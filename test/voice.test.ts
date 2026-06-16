import { describe, it, expect } from 'vitest';
import { voiceFidelity, voiceDistance } from '../src/voice.js';
import type { VoiceSample } from '../src/schema.js';

const vs = (text: string, length_class: VoiceSample['length_class'] = 'short'): VoiceSample => ({
  text, emotion: 'calm', occasion: 'smalltalk', length_class, register: 'to_human', is_identity_challenge: false,
});

// 一个口风极短、爱说「咋了/行/不用」的人
const clipped = [vs('咋了', 'quip'), vs('行', 'quip'), vs('不用', 'quip'), vs('改天吧今天累', 'short')];

describe('voiceFidelity (v2.4.6) — 想法像但口语不像 的度量', () => {
  it('a reply in the person\'s clipped idiom scores higher than a verbose one', () => {
    const inVoice = voiceFidelity('行，咋了', clipped);
    const outVoice = voiceFidelity('好的，我非常乐意为你详细说明这个问题的来龙去脉', clipped);
    expect(inVoice.score).toBeGreaterThan(outVoice.score);
  });

  it('length fit rewards matching the person\'s length repertoire', () => {
    const short = voiceFidelity('行', clipped);
    const essay = voiceFidelity('这是一段非常长的回答'.repeat(8), clipped);
    expect(short.lengthFit).toBe(1); // quip ∈ repertoire
    expect(essay.lengthFit).toBeLessThan(1); // long not in a quip/short repertoire
  });

  it('detects quirks/catchphrases verbatim', () => {
    const r = voiceFidelity('鸭总瞄一眼进度', clipped, ['鸭总']);
    expect(r.quirkHits).toContain('鸭总');
  });

  it('returns 0 on empty inputs', () => {
    expect(voiceFidelity('', clipped).score).toBe(0);
    expect(voiceFidelity('行', []).score).toBe(0);
  });
});

describe('voiceDistance — 合成人群互异性', () => {
  it('two distinct voices are far apart; identical corpora are 0', () => {
    const a = [vs('哥今天必须练一个'), vs('先干起来再说')];
    const b = [vs('这个有必要吗能省就省'), vs('孩子的事不能含糊')];
    expect(voiceDistance(a, b)).toBeGreaterThan(0.7); // 不同的嘴
    expect(voiceDistance(a, a)).toBe(0); // 同一份语料
  });
});
