// Deterministic pre-flight on a PersonaRecord: does it carry what the realness
// research says it needs before we ever instantiate it? Pure logic, fully testable.

import type { PersonaRecord } from './schema.js';

export interface ReadinessReport {
  ok: boolean; // no hard issues
  issues: string[]; // must-fix before use
  warnings: string[]; // realness will suffer
}

export function assessRealnessReadiness(p: PersonaRecord): ReadinessReport {
  const issues: string[] = [];
  const warnings: string[] = [];

  if (p.voice_samples.length === 0) {
    issues.push('no voice_samples — few-shot real quotes are the main realness engine');
  }
  if (p.conversational.knowledge_gaps.length === 0) {
    // "knows everything / answers anything" is a top AI-tell (Character-LLM)
    issues.push('no knowledge_gaps — a persona that knows everything reads as AI');
  }

  // public-figure (VC) honesty gate: may only restate traceable public content
  if (p.provenance === 'public_figure_grounded') {
    if (p.grounding_policy !== 'restate_only') {
      issues.push("public_figure_grounded requires grounding_policy='restate_only'");
    }
    if (p.data.public_corpus_refs.length === 0) {
      issues.push('public_figure_grounded but no public_corpus_refs to restate from');
    }
  }

  // an identity-challenge sample is the interrogation命门
  if (!p.voice_samples.some((s) => s.is_identity_challenge)) {
    warnings.push('no "are you an AI?" voice sample — interrogation realness will leak');
  }

  // multi-state coverage (emotion × occasion) keeps the voice from flattening
  const emotions = new Set(p.voice_samples.map((s) => s.emotion));
  const occasions = new Set(p.voice_samples.map((s) => s.occasion));
  if (emotions.size < 3) warnings.push(`voice_samples span only ${emotions.size} emotion(s) (<3)`);
  if (occasions.size < 3) warnings.push(`voice_samples span only ${occasions.size} occasion(s) (<3)`);

  for (const s of p.stance) {
    if (s.reasons.length === 0) warnings.push(`stance "${s.topic}" has no reasons (abstract = AI-tell)`);
  }
  if (p.reflections.length === 0) {
    warnings.push('no reflections — self-concept will be reconstructed ad hoc, less stable');
  }

  // spine validator: every causal root must be grounded in >=2 verbatim samples,
  // else one mis-distilled root self-consistently generates a batch of wrong lines.
  if (p.causal_spine && p.causal_spine.length) {
    const g = spineGroundedness(p);
    if (g < 1) {
      warnings.push(
        `causal_spine groundedness ${Math.round(g * 100)}% — every root needs ≥2 verbatim voice_sample refs`,
      );
    }
  }

  return { ok: issues.length === 0, issues, warnings };
}

/** fraction of causal-spine roots grounded in >=2 real verbatim texts (1 = all).
 *  Evidence may live in voice_samples OR transcript_chunks — both are verbatim
 *  (real-world day-1 submissions legitimately cite interview quotes from chunks). */
export function spineGroundedness(p: PersonaRecord): number {
  const spine = p.causal_spine ?? [];
  if (spine.length === 0) return 1;
  const texts = new Set([
    ...p.voice_samples.map((s) => s.text),
    ...p.data.transcript_chunks,
  ]);
  const grounded = spine.filter((r) => r.evidence_refs.filter((e) => texts.has(e)).length >= 2).length;
  return grounded / spine.length;
}
