import { describe, it, expect } from 'vitest';
import { PersonaRecord } from '../src/schema.js';
import { assessRealnessReadiness, spineGroundedness } from '../src/readiness.js';
import { samplePersona } from './fixture.js';

describe('spine validator (P2)', () => {
  const ref0 = samplePersona.voice_samples[0]!.text;
  const ref1 = samplePersona.voice_samples[1]!.text;

  it('groundedness = 1 when every root has ≥2 real voice_sample refs', () => {
    const p = PersonaRecord.parse({
      ...samplePersona,
      causal_spine: [{ root: 'r1', generates: ['x'], evidence_refs: [ref0, ref1] }],
    });
    expect(spineGroundedness(p)).toBe(1);
    expect(assessRealnessReadiness(p).warnings.join()).not.toMatch(/groundedness/);
  });

  it('warns when a root is ungrounded (refs not in voice_samples)', () => {
    const p = PersonaRecord.parse({
      ...samplePersona,
      causal_spine: [{ root: 'r1', generates: ['x'], evidence_refs: ['编造的不存在的话'] }],
    });
    expect(spineGroundedness(p)).toBe(0);
    expect(assessRealnessReadiness(p).warnings.join()).toMatch(/groundedness/);
  });
});

describe('assessRealnessReadiness', () => {
  it('passes a well-formed persona', () => {
    const r = assessRealnessReadiness(samplePersona);
    expect(r.ok).toBe(true);
    expect(r.issues).toEqual([]);
  });

  it('fails when there are no knowledge gaps (knows-everything = AI-tell)', () => {
    const p = PersonaRecord.parse({
      ...samplePersona,
      conversational: { ...samplePersona.conversational, knowledge_gaps: [] },
    });
    const r = assessRealnessReadiness(p);
    expect(r.ok).toBe(false);
    expect(r.issues.join()).toMatch(/knowledge_gaps/);
  });

  it('fails a public figure without restate_only + corpus', () => {
    const p = PersonaRecord.parse({
      ...samplePersona,
      provenance: 'public_figure_grounded',
      recognizable_identity: true,
      // grounding_policy left default 'open', no public_corpus_refs
    });
    const r = assessRealnessReadiness(p);
    expect(r.ok).toBe(false);
    expect(r.issues.join()).toMatch(/restate_only/);
    expect(r.issues.join()).toMatch(/public_corpus_refs/);
  });

  it('warns when no identity-challenge sample exists', () => {
    const p = PersonaRecord.parse({
      ...samplePersona,
      voice_samples: samplePersona.voice_samples.map((s) => ({ ...s, is_identity_challenge: false })),
    });
    const r = assessRealnessReadiness(p);
    expect(r.ok).toBe(true); // a warning, not a hard fail
    expect(r.warnings.join()).toMatch(/are you an AI/i);
  });
});
