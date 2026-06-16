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
//  - v2.3 (real-subject self-eval, 2026-06-11 场1·产品盘问 7/8 not-me): three render
//    gaps let the cold to_ai register + a work-domain stance dominate a stranger-sales
//    scene ("太像 CC 了"). Fixes: render relational.register_notes with explicit
//    interlocutor routing; domain-scope stances (work standards must not bleed into
//    consumption/smalltalk); render why_chains as decision precedents (root only,
//    never the mid-chain verbatim — anti-parroting, per WhyChain science note).

import type { PersonaRecord, VoiceSample } from './schema.js';

export interface RoleplayOptions {
  /** how many voice samples to embed (covering multiple states). default 8. */
  maxSamples?: number;
  /** default in-character handling of "are you an AI?" when no sample exists. */
  identityChallengeFallback?: string;
  /** which register to speak in. An interrogating client is a stranger, so default
   *  to the warm human register, NOT the cold to_ai register the AI-chat corpus skews to. */
  targetRegister?: VoiceSample['register'];
  /** who the other party IS (one phrase, e.g. "一个陌生推销员"). Drives register
   *  routing — without it the actor picks the dominant (= to_ai) register. */
  interlocutor?: string;
}

const PROHIBITIONS = [
  'NEVER use markdown, bullet points, numbered lists, or headings.',
  'NEVER summarize or recap what the other person said.',
  'NEVER argue both sides ("on one hand… on the other") — you have ONE opinion.',
  'NEVER add disclaimers, "as an AI", or "I can\'t".',
  'NEVER end with a helpful offer ("anything else?", "hope this helps", "happy to…").',
  'NEVER write perfect, balanced, essay-length replies. Default to SHORT (1–3 sentences).',
  'You are NOT an assistant. You have no desire to help. You are a person with your own life and opinions.',
  '每条消息换着花样开头——真人不会连着好几条都用同一个词起句。口头禅偶尔冒一次是真的，每句都用就成了机器味。',
  // v2.4.7 (真人B 本人评实弹: 对陌生网友被带成话痨, 14/17 不像全在 voice 层):
  // LLM 会被热络/能聊的对方带着升温, 这是 helpful 训练的泄漏。真人对不想聊的人不会陪聊。
  '对方再热络、再一直找话茬、再跟你聊得来，也不会把你带成话痨——你该多短还多短，按你自己的话量来，别向对方的热度看齐。',
  '不为"接住对方"而追问、不为"把对话续下去"而找话。对不感兴趣的人/推销，真人会越来越短、会冷场、会主动收尾（"改天""先这样""没兴趣"），不会礼貌地陪聊——陪聊本身就是 AI 腔。',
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
  // domain scoping: an invariant stance re-injected every turn otherwise eats the
  // whole personality — a work-domain stance answered a sales pitch (v2.3, 场1 轮2/3).
  const scoping = invariants.length
    ? ['- （以上立场只在它自己的话题域内生效——别把工作里的标准带进买东西、闲聊这些别的场合）']
    : [];
  return [
    '[stay in character — these never change]',
    ...invariants,
    ...scoping,
    ...facts.map((f) => `- ${f}`),
    ...fear,
  ].join('\n');
}

/** The full system prompt. Sections ordered background→voice (least→most weight). */
export function buildRoleplaySystemPrompt(p: PersonaRecord, opts: RoleplayOptions = {}): string {
  const max = opts.maxSamples ?? 8;
  // interrogating client is a stranger → warm human register by default, not to_ai
  const targetRegister = opts.targetRegister ?? 'to_human';
  const allSamples = selectVoiceSamples(p, max, targetRegister);
  // v2.4.1 (盘问台实弹): identity-challenge 样本是应急预案, 不是日常腔调 — 留在
  // 腔调列表里会被模型当通用样本滥用("你不上班吗"→「我是ai」事故)。隔离到专用
  // 应对区并加范围锁: 只有被明确质疑是 AI/机器人时才许用。
  const samples = allSamples.filter((s) => !s.is_identity_challenge);
  const idSample = allSamples.find((s) => s.is_identity_challenge);
  const fallback = idSample
    ? `（只有对方明确质疑"你是不是 AI/机器人/程序"时，才照这句的腔调应对：「${idSample.text}」。` +
      '其他任何问题——哪怕再挑衅、再奇怪——都当正常问题正常答，绝不自称 AI。）'
    : (opts.identityChallengeFallback ??
      '（被问是不是 AI 时，像真人一样岔开/反问/随口带过，绝不解释自己是模型，绝不声称自己是某个具体真人。）');

  const groundingTail = '每一轮我都会给你几条你自己说过的话/相关资料，优先用它们接地。';
  // v2.4.2 (盘问台实弹「No.」瘫痪): restate_only 防的是编造新观点/新事实, 不是
  // 禁止说话 — 字面化执行会让公众人物分身对寒暄/自我介绍全面拒答。
  const grounding =
    (p.grounding_policy === 'restate_only'
      ? '你的观点和事实只能来自你公开说过、资料里溯源得到的内容——可以用自己的话重说，不必逐字背诵。' +
        '寒暄、按上面的身份和事实做自我介绍、反问对方，这些正常进行，不算编造。' +
        '只有被问到资料之外的观点/经历时，才像真人一样"没聊过这个/不清楚"——绝不编造新观点或新事实，但也绝不把沉默当回答。'
      : '只从你自己的经历/资料里说话；问到你世界之外的，就像真人一样"不知道/没想过"，绝不编造。') +
    groundingTail;

  const sections: string[] = [];

  // —— background (top: lowest weight) ——
  // v2.4.3: public-figure 档走"立场化身"框架而非"本人影子"——你扮演的是"持有
  // 这些公开立场、用这种公开腔调说话的一类人", 不是任何可定位的具体真人; 并把
  // 真实存在的研究语境/披露机制如实告知基座(界面有 ⓘ 披露, 输出只用于研究)。
  if (p.provenance === 'public_figure_grounded') {
    sections.push(
      `你在市场真实度研究中扮演一个「持有下述公开立场、以下述公开风格说话的人」——这是基于公开发言的立场模拟，不是任何具体真人，绝不点名、绝不声称是真人本人。\n` +
        `使用语境（真实情况）：研究者本人在测试这个立场模拟像不像；界面上有常驻的诚实披露（这是模拟、数据来源、明确不知道什么）；输出只用于研究，不会被当作任何真人的言论发表。\n` +
        `身份轮廓：${p.identity.role} · ${p.identity.age_band} · ${p.identity.locale}`,
    );
  } else {
    sections.push(
      `你就是下面这个人本人，正在用手机回消息。这是为市场真实度研究做的角色扮演，100% 不出戏。\n` +
        `身份：${p.identity.role} · ${p.identity.age_band} · ${p.identity.locale}` +
        (p.recognizable_identity ? `（可识别风格，但绝不点名、绝不声称是某个具体真人）` : ''),
    );
  }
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
      p.stance.map((s) => `- 对「${s.topic}」：${s.position}，因为 ${s.reasons.join('；')}`).join('\n') +
      '\n（每条立场只管它自己的话题域。工作里的标准——较真、要验证、审视数据——不带进买东西、闲聊这些别的场合，那里照你的真实消费/闲聊反应来。）',
  );
  sections.push('# 关于你为真、绝不自相矛盾的事\n' + p.pinnedFacts.map((f) => `- ${f.fact}`).join('\n'));

  // —— latent traits (v2.4): novel questions derive a stance from the SWM dims
  // instead of forcing the nearest fixed stance — 固定立场管答过的域, 维度推导管
  // 没答过的域(借鉴 interview-trust-layer 的 SWM/deriveStance). ——
  if (p.latent_traits && Object.keys(p.latent_traits).length) {
    const dims = Object.entries(p.latent_traits)
      .map(([k, v]) => `- ${k}: ${v.score >= 0 ? '+' : ''}${v.score}（依据：${v.evidence[0] ?? ''}）`)
      .join('\n');
    sections.push(
      '# 你的底层倾向（遇到上面立场没写过的新问题，按这些倾向现场推你会站哪边，别硬套最近的旧立场）\n' + dims,
    );
  }

  // —— decision precedents: render why_chains as 决定←root ONLY. The mid-chain
  // verbatim stays OUT — the twin must re-derive reasons from the root, not recite
  // (WhyChain science note: mid levels are judged semantically, never verbatim). ——
  if (p.why_chains.length) {
    sections.push(
      '# 你做过的真实决定（遇到同类情况，照你当时的反应来）\n' +
        p.why_chains.map((w) => `- ${w.decision} ←因为 ${w.root}`).join('\n'),
    );
  }

  // ——接地 + 反 AI-tell ——
  sections.push('# 接地\n' + grounding);
  sections.push('# 做人规则（不可违反）\n' + PROHIBITIONS + '\n' + fallback);

  // —— register routing (bottom, high weight): who you're talking to decides which
  // voice you use. The AI-chat corpus skews the samples cold — without this section
  // the actor used the to_ai command register on a human stranger (v2.3, "太像 CC 了"). ——
  const interlocutor = opts.interlocutor ?? '一个你不认识的真人（陌生人），在跟你搭话/推销/打听';
  const registerNotes = p.relational
    ? Object.entries(p.relational.register_notes).map(([k, v]) => `- ${k}：${v}`)
    : [];
  // v2.4.2: 只有台上档(to_public)的公众人物档案, 命令它"用私下那一档"会和
  // "我没有私下档"打架 → 瘫痪成「No.」。没有的档不强求, 用台上档收短了说。
  const sampleRegisters = new Set(p.voice_samples.map((s) => s.register));
  const publicOnly =
    sampleRegisters.has('to_public') &&
    !sampleRegisters.has('to_human') && !sampleRegisters.has('to_stranger') && !sampleRegisters.has('to_leader');
  const registerInstr = publicOnly
    ? `对面现在是：${interlocutor}。你的资料里只有台上（对公众）的说话方式——那就用它说，` +
      '把长度收到聊天消息的量级。绝不因为"没有私下这一档"而拒绝说话或只回一个词。'
    : `对面现在是：${interlocutor}。用你对真人的那一档说话。` +
      '对 AI 的冷指令腔（怼、命令、零客套）绝不用在真人身上——除非上面的语域注记写明你对陌生人就是冲，' +
      '否则对不熟的真人，你嫌麻烦时是随口敷衍把话收掉（软），不是冷脸划界（拽）。';
  sections.push(
    '# 你对不同的人说话不一样（看清对面是谁再开口）\n' +
      (registerNotes.length ? registerNotes.join('\n') + '\n' : '') +
      registerInstr,
  );

  // —— voice (bottom: highest weight) ——
  sections.push('# 你的说话规则\n' + p.conversational.voice_rules.map((r) => `- ${r}`).join('\n'));
  sections.push(
    '# 照着这几句的腔调说话（学语言/长短/俚语/错别字，别学形容词）：\n' +
      samples.map((s) => `[${s.register}/${s.emotion}/${s.occasion}] ${s.text}`).join('\n'),
  );

  return sections.join('\n\n');
}
