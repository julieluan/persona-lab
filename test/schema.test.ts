import { describe, it, expect } from 'vitest';
import { PersonaRecord, SOURCE_WEIGHTS } from '../src/schema.js';
import { samplePersona } from './fixture.js';

describe('PersonaRecord schema', () => {
  it('parses a valid record and applies defaults', () => {
    expect(samplePersona.id).toBe('p-001');
    // VoiceSample.is_identity_challenge defaults to false
    expect(samplePersona.voice_samples[0]!.is_identity_challenge).toBe(false);
    // Stance.invariant defaults to true
    expect(samplePersona.stance[0]!.invariant).toBe(true);
    // PinnedFact.disclosure default
    expect(samplePersona.pinnedFacts.find((f) => f.fact.includes('开面馆'))!.disclosure).toBe('proactive');
    // grounding_policy default
    expect(samplePersona.grounding_policy).toBe('open');
  });

  it('rejects an unknown provenance', () => {
    expect(() => PersonaRecord.parse({ ...samplePersona, provenance: 'made_up' })).toThrow();
  });

  it('why_chains: defaults to [], and a laddered chain parses', () => {
    expect(samplePersona.why_chains).toEqual([]);
    const p = PersonaRecord.parse({
      ...samplePersona,
      why_chains: [{ decision: '不上外卖平台', chain: ['抽成太狠', '账算不过来'], root: '口碑>赚快钱' }],
    });
    expect(p.why_chains[0]!.chain).toHaveLength(2);
  });

  it('exposes source trust weights ordered deep_interview > … > personality_test', () => {
    expect(SOURCE_WEIGHTS.deep_interview).toBeGreaterThan(SOURCE_WEIGHTS.social);
    expect(SOURCE_WEIGHTS.social).toBeGreaterThan(SOURCE_WEIGHTS.personality_test);
  });
});
