// The distill → instantiate → SUBJECT-judges → refine loop (debate decision C).
// Distillation is NOT one-shot extraction; we only got a faithful twin via ~8 rounds
// of "imitate → subject says not-me → fix". This module is the pure-logic skeleton of
// that loop (the LLM calls — generate reply, regenerate root — are the caller's job).
//
// Three load-bearing rules from the debate:
//  - held-out: judge fidelity on samples NOT used to distill (testing on the training
//    set is self-deception).
//  - by-layer routing + anti-sample double-sign: the subject supplies RECALL ("not me"),
//    precision comes from a 3rd party. A voice "not-me" only becomes an anti-sample if a
//    blind 2AFC ALSO flags it — else the subject just deletes their own guarded texture.
//  - stopping rule: freeze when the subject can no longer tell — hard brake on fiddling.

import type { VoiceSample } from './schema.js';

/** Reserve a held-out slice of voice_samples used ONLY for forced-choice judging.
 *  Deterministic (every `holdEvery`-th item) so it's reproducible. */
export function heldOutSplit(
  samples: VoiceSample[],
  holdEvery = 4,
): { distill: VoiceSample[]; heldOut: VoiceSample[] } {
  const distill: VoiceSample[] = [];
  const heldOut: VoiceSample[] = [];
  samples.forEach((s, i) => ((i + 1) % holdEvery === 0 ? heldOut : distill).push(s));
  return { distill, heldOut };
}

export type RejectionLayer = 'voice' | 'spine' | 'unknown';

export interface Rejection {
  /** which layer the subject's "not me" hit. */
  layer: RejectionLayer;
  /** for a voice rejection: did a blind 3rd-party 2AFC ALSO flag the agent line as fake? */
  thirdPartyConfirms?: boolean;
  note?: string;
}

export type RouteAction = 'anti_sample' | 'regenerate_root' | 'log_self_image_suspect' | 'hold';

export interface RouteResult {
  action: RouteAction;
  reason: string;
}

/** Route a "not me" verdict by layer — never dump it straight into PROHIBITIONS
 *  (per-turn injection == permanent pollution). */
export function routeRejection(r: Rejection): RouteResult {
  if (r.layer === 'spine') {
    return { action: 'regenerate_root', reason: '动机/深层打脸 → 回 causal_spine 改 root，不进 prohibitions' };
  }
  if (r.layer === 'voice') {
    return r.thirdPartyConfirms
      ? { action: 'anti_sample', reason: '语气层 + 第三方盲评也判假 → 升级为 anti-sample' }
      : { action: 'hold', reason: '仅本人说不像、第三方分不出 → 进 iteration_log 待验证，不污染 prohibitions' };
  }
  return { action: 'log_self_image_suspect', reason: '判不出差异 → 记日志，疑似 self-image bias（本人想删自己的防备体温）' };
}

/** one judging round: the subject's forced-choice accuracy on held-out items. */
export interface Round {
  twoAFCAccuracy: number; // 0.5 = subject can't tell agent from self = fooled
}

/** Stopping rule: freeze when the subject's discrimination has flattened at/below the
 *  plateau for two rounds running (or stopped falling) — a hard brake on infinite fiddling. */
export function shouldStop(rounds: Round[], plateau = 0.55): boolean {
  if (rounds.length < 2) return false;
  const a = rounds[rounds.length - 2]!;
  const b = rounds[rounds.length - 1]!;
  return a.twoAFCAccuracy <= plateau && b.twoAFCAccuracy <= plateau;
}
