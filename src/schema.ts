// PersonaRecord v2 — the distilled, reusable representation of one person.
// One schema spans all three uses: distillation OUTPUT, role-play INPUT, and the
// (reserved) prediction-coupling source. Field choices are research-driven:
//  - tagged multi-state voice library  → few-shot voice is the main realness engine,
//    and under adversarial pressure models pull ~35% more from samples (RAGs-to-Riches).
//  - explicit knowledge boundary        → "knows everything" is a top AI-tell (Character-LLM).
//  - per-source confidence weights       → deep-interview > self-dialogue > social > cdp > test
//    (atypica self-reported 0.85 / 0.79 / 0.73 / 0.55).
//  - reflections w/ evidence            → stable self-concept (Stanford Generative Agents).
//  - provenance + grounding_policy       → real_twin vs synthetic vs public-figure honesty line.

import { z } from 'zod';

export const Provenance = z.enum(['real_twin', 'synthetic_grounded', 'public_figure_grounded']);

export const Emotion = z.enum(['calm', 'annoyed', 'guarded', 'excited', 'dismissive', 'bored', 'sad']);
export const Occasion = z.enum([
  'smalltalk', 'pushed', 'money_stakes', 'reluctant', 'identity_challenge', 'expertise',
]);
export const LengthClass = z.enum(['quip', 'short', 'long']);

/** A verbatim line in the person's own voice, tagged so the runtime can retrieve
 *  the sample matching the current emotional/occasional context. Keep typos & slang. */
/** Who the sample was spoken to. Register is NOT constant across interlocutors —
 *  人对 AI 是冷档(指令/极简/无寒暄)，对真人是暖档。Distilling only from AI-chat
 *  logs yields the cold register, which reads as MORE AI-like to a human — fatal
 *  for an interrogation agent that must pass as human talking to a human. */
// to_stranger = an interrogating client (not the warm friend register, not cold to_ai).
// to_public = 台上档(公众人物的演讲/长文/播客语料全是这一档 — 公开语料蒸馏的
// 已知边界: 只有台上的 ta, 没有私下档; 见 docs/vc-pilot-runbook.md)。
export const Register = z.enum(['to_ai', 'to_human', 'to_leader', 'to_stranger', 'to_public']);

export const VoiceSample = z.object({
  text: z.string(),
  emotion: Emotion,
  occasion: Occasion,
  length_class: LengthClass,
  register: Register.default('to_ai'),
  /** A real-person reply to "are you an AI / a real person?" — the interrogation命门. */
  is_identity_challenge: z.boolean().default(false),
});
export type VoiceSample = z.infer<typeof VoiceSample>;

/** A stance with reasons in the person's OWN words. `invariant` stances are
 *  re-injected every turn and must survive adversarial pushback. */
export const Stance = z.object({
  topic: z.string(),
  position: z.enum(['love', 'like', 'neutral', 'dislike', 'reject']),
  reasons: z.array(z.string()),
  invariant: z.boolean().default(true),
  /** position and warmth are ORTHOGONAL: a cold to_ai sample only proves cold delivery,
   *  it must NOT be read as dislike/reject. Guards against register polluting stance. */
  warmth_register_dependent: z.boolean().default(false),
});
export type Stance = z.infer<typeof Stance>;

/** A fact that must never be contradicted; `disclosure` prevents the persona from
 *  dumping background it would only reveal if asked (over-sharing is itself an AI-tell). */
export const PinnedFact = z.object({
  fact: z.string(),
  disclosure: z.enum(['proactive', 'if_asked', 'guarded']).default('if_asked'),
});
export type PinnedFact = z.infer<typeof PinnedFact>;

/** A high-level self-insight synthesized from raw memories, with evidence refs
 *  (Stanford reflection: `insight (because of 1, 5, 3)`). Drives stable self-concept. */
export const Reflection = z.object({
  insight: z.string(),
  because_of: z.array(z.string()), // ids or verbatim quotes of source memories
});
export type Reflection = z.infer<typeof Reflection>;

export const Ocean = z
  .object({
    openness: z.number(),
    conscientiousness: z.number(),
    extraversion: z.number(),
    agreeableness: z.number(),
    neuroticism: z.number(),
  })
  .partial();

export const DataSource = z.enum([
  'deep_interview', 'self_dialogue', 'social', 'cdp', 'personality_test', 'public_corpus',
]);
export type DataSource = z.infer<typeof DataSource>;

/** Per-source confidence weight — how much we trust data of this provenance. */
export const SourceConfidence = z.object({ source: DataSource, weight: z.number() });

// ===== Deep layers (distill TOP-DOWN; these are register-independent, stable, and
// generate the surface behaviour/voice — see causal_spine). The flat fields above
// cover the shallow layers (① language=voice_*, ② behavior=behavioralAnchors,
// ③ cognition=reflections); the objects below are the deep layers ④⑤⑥⑦⑧. =====

/** ④ goal — what they're actually chasing; work is usually a means to it. */
export const GoalLayer = z.object({
  drivers: z.array(z.string()), // ranked wants
  end_state: z.string(), // what "free / done" looks like
  work_is_means: z.boolean(),
  red_lines: z.array(z.string()), // what will NOT be sacrificed
});

/** ⑤ belief / value — what they hold true; generates behaviour. */
export const BeliefLayer = z.object({
  core_beliefs: z.array(z.string()),
  despises: z.array(z.string()),
  success_def: z.string(),
  causal_priorities: z.array(z.string()), // e.g. "口碑>赚快钱"
});

/** ⑦ emotion core — the fear/wound/sanctuary that gives the twin 体温. Without it
 *  a goal+belief persona reads as a rational robot and fails interrogation. */
export const EmotionCore = z.object({
  core_fear: z.string(),
  wound: z.string(), // and the defence it triggers
  restoration: z.string(), // when they feel most themselves
  triggers: z.object({ delight: z.array(z.string()), annoy: z.array(z.string()) }).partial(),
});

/** ⑥ identity / self-narrative — who they think they are + formative roots. */
export const IdentityLayer = z.object({
  self_concept: z.array(z.string()),
  roots: z.array(z.string()), // formative conclusions, e.g. "生意起起落落只能自己扛"
  drive: z.string(), // e.g. creator > conformity
  self_aware_blindspots: z.array(z.string()),
});

/** ⑧ relational — circle, trust stance, and per-interlocutor register notes. */
export const RelationalLayer = z.object({
  circle_size: z.string(),
  trust_stance: z.string(),
  register_notes: z.record(z.string()), // to_ai / to_human / to_leader
});

/** ⑨ latent traits — Subjective-World-Model dims (v2.4, 借鉴 interview-trust-layer
 *  的 SWM/deriveStance 思路): "建模这个人, 不是建模 ta 对某题的答案"。陌生问题的
 *  立场从这些维度推导, 而不是查固定 stance 表 — 这是 stance 域隔离的另一半:
 *  固定立场管"答过的域", 维度推导管"没答过的域"。
 *  Dreamer 纪律: score ∈ [-1,1] 且每维 ≥1 条 verbatim 证据, 无证据就别写这一维
 *  (进 coverage_gaps) — 八个标准维见 SWM_DIMENSIONS, 蒸馏者可加自定义维。 */
export const SWM_DIMENSIONS = [
  'economicIdeology', //  -1 求稳保障 … +1 市场/机会导向
  'institutionalTrust', // -1 深度不信任 … +1 信任体制/平台
  'antiElite', //          0 … +1 反感权威/精英
  'selfReliance', //       0 … +1 凭本事/自己扛
  'riskPreference', //     0 … +1 喜欢变化/上行空间
  'riskAversion', //       0 … +1 防御性/怕损失
  'fairnessVsLiberty', //  -1 自由优先 … +1 公平优先
  'inGroupLoyalty', //     0 … +1 自己人意识
] as const;

export const LatentTrait = z.object({
  score: z.number().min(-1).max(1),
  evidence: z.array(z.string()).min(1), // 无证据不打分 — 和 spine 同纪律
});
export const LatentTraits = z.record(z.string(), LatentTrait);
export type LatentTraits = z.infer<typeof LatentTraits>;

/** A fully-laddered reasoning chain for ONE real decision: 决定 → 为什么 → 为什么
 *  → root. Captures the thinking PATH, not just the choice — two people can pick the
 *  same option via entirely different chains. Science note (Nisbett & Wilson 1977):
 *  mid-level reasons are partly post-hoc and drift across retellings, so the twin is
 *  judged on "terminal root converges + mid levels semantically同向", never verbatim. */
export const WhyChain = z.object({
  decision: z.string(), // the anchored real decision
  chain: z.array(z.string()), // verbatim reasons, shallow → deep
  root: z.string(), // terminal root; should match a causal_spine root
});

/** the generative spine: which belief generates which surface behaviours/voice.
 *  This is what keeps the twin self-consistent under interrogation — deep beliefs
 *  auto-produce coherent surface answers instead of memorised flat settings. */
export const CausalSpine = z.array(
  z.object({
    root: z.string(),
    generates: z.array(z.string()),
    /** ≥2 verbatim voice_sample texts that ground this root. A deep root errs more
     *  expensively than a surface one (the subject half-nods at almost any "fear"),
     *  so writing a root requires evidence — the spine validator enforces this. */
    evidence_refs: z.array(z.string()).default([]),
  }),
);

export const PersonaRecord = z.object({
  id: z.string(),
  provenance: Provenance,

  // —— honesty / legal layer ——
  /** ALWAYS anonymized at the output layer (real names = infringement risk). */
  display_name: z.string(),
  /** true for the VC public-figure case: recognizable by style, never named. */
  recognizable_identity: z.boolean().default(false),
  /** 'restate_only' = may only say things traceable to public_corpus (grounding gate). */
  grounding_policy: z.enum(['open', 'restate_only']).default('open'),
  disclaimer: z.string().optional(),

  identity: z.object({ age_band: z.string(), role: z.string(), locale: z.string() }),

  // —— grounding data (RAG sources) ——
  data: z.object({
    /** deep-interview + the person's own dialogue logs (e.g. the ~2000-line corpus). */
    transcript_chunks: z.array(z.string()).default([]),
    /** public figures only: podcasts / posts / essays the agent may restate from. */
    public_corpus_refs: z.array(z.string()).default([]),
    artifacts: z.array(z.string()).default([]),
  }),

  // —— who they are ——
  stance: z.array(Stance),
  behavioralAnchors: z.array(z.string()),
  pinnedFacts: z.array(PinnedFact),
  conversational: z.object({
    /** executable micro-rules (sentence length, punctuation tics, no bullet lists…),
     *  each ideally anchored by a voice_sample — not adjectives. */
    voice_rules: z.array(z.string()),
    quirks: z.array(z.string()),
    /** hard boundaries: topics this person genuinely does NOT know / care about. */
    knowledge_gaps: z.array(z.string()),
  }),
  voice_samples: z.array(VoiceSample),
  emotional_triggers: z
    .object({ delight: z.array(z.string()), annoy: z.array(z.string()), bored: z.array(z.string()) })
    .partial(),
  reflections: z.array(Reflection).default([]),
  ocean: Ocean.optional(),

  // —— provenance / quality metadata ——
  source_confidence: z.array(SourceConfidence).default([]),
  field_confidence: z.record(z.number()).default({}),
  coverage_gaps: z.array(z.string()).default([]),

  // —— deep layers (optional so a thin/early persona still validates) ——
  goal: GoalLayer.optional(),
  belief: BeliefLayer.optional(),
  emotion_core: EmotionCore.optional(),
  identity_layer: IdentityLayer.optional(),
  relational: RelationalLayer.optional(),
  causal_spine: CausalSpine.optional(),
  why_chains: z.array(WhyChain).default([]),
  /** ⑨ SWM dims — novel-question stance derivation (v2.4); 无证据的维不许写。 */
  latent_traits: LatentTraits.optional(),

  // —— reserved for prediction-layer coupling (write-only this round) ——
  stanceCache: z.record(z.any()).optional(),
  consistencyChecksum: z.string().optional(),
});
export type PersonaRecord = z.infer<typeof PersonaRecord>;

/** Default trust weights by data source (atypica self-reported, normalized 0..1). */
export const SOURCE_WEIGHTS: Record<z.infer<typeof DataSource>, number> = {
  deep_interview: 0.85,
  self_dialogue: 0.82,
  social: 0.79,
  public_corpus: 0.75,
  cdp: 0.73,
  personality_test: 0.55,
};
