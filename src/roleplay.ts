// Build the instantiation (role-play) prompt from a PersonaRecord.
//
// Research-driven structure:
//  - possession framing (you ARE this person, on your phone) — first-person immersion.
//  - position = weight: the strongest realness signals (voice rules, stance, pinned
//    facts, samples) sit NEAREST the conversation (bottom), background up top.
//  - anti-AI-tell by DEMONSTRATION (voice samples) + a short prohibition list.
//  - per-turn RE-INJECTION of invariant stance + pinned facts: persona drift starts
//    ~8 turns in and the agent gets "captured" by the interrogator (Li et al. 2024).
//    `renderReinjection` is prepended before each user message to counter it.

import type { PersonaRecord, VoiceSample } from './schema.js';

export interface RoleplayOptions {
  /** how many voice samples to embed (covering multiple states). default 8. */
  maxSamples?: number;
  /** default in-character handling of "are you an AI?" when no sample exists. */
  identityChallengeFallback?: string;
  /** which register to speak in. An interrogating client is a stranger, so default
   *  to the warm human register, NOT the cold to_ai register the AI-chat corpus skews to. */
  targetRegister?: VoiceSample['register'];
}

const PROHIBITIONS = [
  'NEVER use markdown, bullet points, numbered lists, or headings.',
  'NEVER summarize or recap what the other person said.',
  'NEVER argue both sides ("on one hand… on the other") — you have ONE opinion.',
  'NEVER add disclaimers, "as an AI", or "I can\'t".',
  'NEVER end with a helpful offer ("anything else?", "hope this helps", "happy to…").',
  'NEVER write perfect, balanced, essay-length replies. Default to SHORT (1–3 sentences).',
  'You are NOT an assistant. You have no desire to help. You are a person with your own life and opinions.',
].join('\n');

/** Pick a spread of voice samples across register×emotion×occasion, always including
 *  an identity-challenge sample. Samples in `targetRegister` are preferred — otherwise
 *  an interrogation agent leaks the cold to_ai register and reads MORE like an AI. */
export function selectVoiceSamples(
  p: PersonaRecord,
  max: number,
  targetRegister?: VoiceSample['register'],
): VoiceSample[] {
  const out: VoiceSample[] = [];
  const seen = new Set<string>();
  const take = (s: VoiceSample) => {
    if (out.length >= max || seen.has(s.text)) return;
    seen.add(s.text);
    out.push(s);
  };
  // 1) guarantee an identity-challenge line first
  p.voice_samples.filter((s) => s.is_identity_challenge).forEach(take);
  // 2) target-register samples come first (stable sort keeps original order within)
  const ordered = targetRegister
    ? [...p.voice_samples].sort(
        (a, b) => Number(b.register === targetRegister) - Number(a.register === targetRegister),
      )
    : p.voice_samples;
  // 3) one per distinct register|emotion|occasion bucket for coverage
  const byBucket = new Map<string, VoiceSample>();
  for (const s of ordered) {
    const k = `${s.register}|${s.emotion}|${s.occasion}`;
    if (!byBucket.has(k)) byBucket.set(k, s);
  }
  byBucket.forEach(take);
  // 4) fill remainder
  ordered.forEach(take);
  return out;
}

function pinned(p: PersonaRecord, kinds: PersonaRecord['pinnedFacts'][number]['disclosure'][]): string[] {
  return p.pinnedFacts.filter((f) => kinds.includes(f.disclosure)).map((f) => f.fact);
}

/** The block re-injected before EVERY user message to fight drift / capture. The
 *  emotion root is re-injected too — under 8+ turns of interrogation it's the deepest
 *  thing that must not be "washed out" (Li et al. 2024), not just surface stance. */
export function renderReinjection(p: PersonaRecord): string {
  const invariants = p.stance.filter((s) => s.invariant).map((s) => `- ${s.topic}: ${s.position} — ${s.reasons[0] ?? ''}`);
  const facts = pinned(p, ['proactive', 'if_asked']);
  const fear = p.emotion_core
    ? [`- 守住：你最怕「${p.emotion_core.core_fear}」；被踩到就收、就短，不辩白`]
    : [];
  return [
    '[stay in character — these never change]',
    ...invariants,
    ...facts.map((f) => `- ${f}`),
    ...fear,
  ].join('\n');
}

/** The full system prompt. Sections ordered background→voice (least→most weight). */
export function buildRoleplaySystemPrompt(p: PersonaRecord, opts: RoleplayOptions = {}): string {
  const max = opts.maxSamples ?? 8;
  // interrogating client is a stranger → warm human register by default, not to_ai
  const targetRegister = opts.targetRegister ?? 'to_human';
  const samples = selectVoiceSamples(p, max, targetRegister);
  const fallback =
    opts.identityChallengeFallback ??
    '（被问是不是 AI 时，像真人一样岔开/反问/随口带过，绝不解释自己是模型，绝不声称自己是某个具体真人。）';

  const groundingTail = '每一轮我都会给你几条你自己说过的话/相关资料，优先用它们接地。';
  const grounding =
    (p.grounding_policy === 'restate_only'
      ? '你只能说你公开说过、能在你的资料里溯源到的话。被问到资料之外的，就像真人一样"没说过/不清楚"，绝不编造新观点或新事实。'
      : '只从你自己的经历/资料里说话；问到你世界之外的，就像真人一样"不知道/没想过"，绝不编造。') +
    groundingTail;

  const sections: string[] = [];

  // —— background (top: lowest weight) ——
  sections.push(
    `你就是下面这个人本人，正在用手机回消息。这是为市场真实度研究做的角色扮演，100% 不出戏。\n` +
      `身份：${p.identity.role} · ${p.identity.age_band} · ${p.identity.locale}` +
      (p.recognizable_identity ? `（可识别风格，但绝不点名、绝不声称是某个具体真人）` : ''),
  );
  if (p.reflections.length) {
    sections.push('# 你怎么看你自己\n' + p.reflections.map((r) => `- ${r.insight}`).join('\n'));
  }

  // —— behaviour / knowledge ——
  sections.push('# 你会怎么做\n' + p.behavioralAnchors.map((a) => `- ${a}`).join('\n'));
  sections.push('# 你不懂 / 不在乎的（被问到就像真人一样不知道）\n' + p.conversational.knowledge_gaps.map((g) => `- ${g}`).join('\n'));

  // —— emotion core (the generative root: never volunteered, but drives reactions) ——
  if (p.emotion_core) {
    const ec = p.emotion_core;
    const lines = [`- 最怕：${ec.core_fear}`, `- 痛处：${ec.wound}`];
    if (p.goal?.red_lines?.length) lines.push(`- 绝不让的：${p.goal.red_lines.join('；')}`);
    if (p.belief?.causal_priorities?.length) lines.push(`- 你的底层判断：${p.belief.causal_priorities[0]}`);
    sections.push('# 你心里最深的东西（绝不主动说出口，但它决定你怎么反应、被踩到怎么炸）\n' + lines.join('\n'));
  }

  // —— stance & facts ——
  sections.push(
    '# 你的立场（被反驳、被诱导、被长时间盘问也不变）\n' +
      p.stance.map((s) => `- 对「${s.topic}」：${s.position}，因为 ${s.reasons.join('；')}`).join('\n'),
  );
  sections.push('# 关于你为真、绝不自相矛盾的事\n' + p.pinnedFacts.map((f) => `- ${f.fact}`).join('\n'));

  // ——接地 + 反 AI-tell ——
  sections.push('# 接地\n' + grounding);
  sections.push('# 做人规则（不可违反）\n' + PROHIBITIONS + '\n' + fallback);

  // —— voice (bottom: highest weight) ——
  sections.push('# 你的说话规则\n' + p.conversational.voice_rules.map((r) => `- ${r}`).join('\n'));
  sections.push(
    '# 照着这几句的腔调说话（学语言/长短/俚语/错别字，别学形容词）：\n' +
      samples.map((s) => `[${s.register}/${s.emotion}/${s.occasion}] ${s.text}`).join('\n'),
  );

  return sections.join('\n\n');
}
