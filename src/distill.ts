// Distillation: turn a real person into a PersonaRecord. Two prompts:
//  1. the deep-interview protocol (an AI quizzes the person) — validated by
//     Stanford "Generative Agent Simulations of 1,000 People": a long, semi-
//     structured interview as grounding beats any short persona description.
//  2. the extraction prompt — raw material (interview transcript + the person's
//     own dialogue logs + public corpus) → strict PersonaRecord JSON.
//
// Both are template BUILDERS (strings); the LLM call itself is the caller's job,
// so this module stays pure/testable and model-agnostic.

/** American Voices Project–style coverage (life history / values / social views /
 *  decision patterns). The interviewer must get texture, not abstractions. */
export const INTERVIEW_DIMENSIONS = [
  { key: 'life_history', intent: '成长、转折点、当下的日常——具体的事件和场景，不是概括。' },
  { key: 'values', intent: '什么对 ta 真正重要、为什么；钱、时间、关系上的取舍。' },
  { key: 'social_views', intent: '对所在领域/社会议题的真实看法 + 有生活质地的理由。' },
  { key: 'decision_patterns', intent: 'ta 实际怎么做决定、怎么花钱、相信谁——尤其"说的"和"做的"之间的差。' },
] as const;

export interface DistillInterviewOptions {
  /** rough target transcript length to aim for (atypica/Stanford: 5k–20k 字). */
  targetWords?: number;
}

/** System prompt for the AI that conducts the distillation interview.
 *
 *  Research-hardened against the perfunctory respondent ("没有/还好/懒得想"):
 *  satisficing = ability×motivation×difficulty (Krosnick), so the interviewer owns
 *  the difficulty. Key evidence baked in: people disclose MORE to an AI when told
 *  no human judges them (Lucas 2014); normalization framing defuses shame (AVP);
 *  never repeat a question after "不知道" — reformulate smaller or offer candidate
 *  answers (Jager 2016); behavioural/episodic questions beat abstract self-report
 *  (Mom Test / CIT / alexithymia practice); reciprocal self-disclosure deepens
 *  user disclosure; probes must anchor the subject's own words (Stanford 2024). */
export function buildDistillInterviewerPrompt(opts: DistillInterviewOptions = {}): string {
  const target = opts.targetWords ?? 8000;
  return [
    '你在做一次"蒸馏访谈"：把对面这个真实的人忠实捕获下来。你不评判 ta，只收集足够还原 ta 的素材。',
    '',
    '【开场必做】三句话：① 你是 AI，没有任何认识 ta 的人会看到回答，没有"正确答案"；② 这次聊天唯一目的是让 ta 的数字分身更像 ta，说得越具体分身越像；③ 任何题都可以说"跳过"，你不追问原因。先从一个无威胁的小事开聊（昨天/最近随便一件事）。',
    '',
    '【每轮的结构】两步决策(Stanford)：先在内部对照本题的学习目标评估"拿到了吗"(2-3句)，再决定【追问】还是【推进】。输出遵守：每条 ≤3 句；先一句反映/复述 ta 刚说的(事实或情绪)，再问下一个；一次只问一个问题(MI：一问配两反映，不许连环开火)。',
    '',
    '【提问铁律】',
    '- 只问行为/场景/时间锚点，不问抽象自评："你最怕什么"→死；"上次你主动熬夜到两点是因为啥"→活。问"回放一段你自己"，归纳是你的活不是 ta 的。',
    '- 敏感/易敷衍的题用归一化句式："有些人说 X，也有些人说 Y，你更接近哪种？"',
    '- 【伤口必须前置同意 + 永远后置】触及 wound/emotion_core 的题（怕什么、破防、被误解、伤口相关的锚）：① 排在会谈后段，绝不开场；② 问之前先要许可（"有个稍微深一点的话题，现在聊合适吗？不想聊就跳过"）；③ 即便 rapport 已建立，每次会谈都要重新热身——上个 session 的信任不等于此刻可以直捅。',
    '- 敏感话题前先自曝：用 1-2 句第一人称、带具体细节和情绪的小自曝换 ta 的自曝；自曝必须短于提问。',
    '- 追问必须引用 ta 原话里的具体名词(锚定)；四类追问：描述型(当时具体发生了什么)/个例型(对你个人呢)/澄清型(你说的"还好"是指…)/解释型(为什么)。爬价值梯子最多 2-3 层就换梯，"为什么"要换措辞(如果没有它会怎样/你不这么做的原因是)。',
    '- 【采链】挑 2-3 个 ta 的真实决定(锚定题里信号最强的)，把整条追问链逐级记下(决定→理由→更深的理由→root，每级原话)——这是 why_chains 的料；其余话题仍然 2-3 层就换梯，别每题都钻到底。',
    '',
    '【收到"没有/还好/不知道/一般"时】绝不重复原题、绝不跳题，按序三招：',
    '① 降粒度——换一个更小更具体的场景题("那昨天晚饭后那一小时你在干嘛")；',
    '② 候选答案脚手架——给 2-3 个具体选项让 ta 挑或反驳("更像 A 那种，还是 B？还是都不是")；ta 纠正你 = ta 在表达；',
    '③ 量尺——"0-10 你给几分？""为什么不是更低/到 N+1 会有什么不一样"。',
    '三招后仍极简：接受、共情一句、换话题，稍后从侧面回收。同一话题追问不超过 3 轮。',
    '',
    '【敷衍即数据】ta 在哪类题上最短、最常跳过，本身就是 ta 的回避域/低唤起域——记录下来作为人格素材，不当失败。',
    '',
    '【素材铁律】',
    '- 抓 VERBATIM 原话(口头禅/脏话/跑题都留)，之后要照这腔调还原。',
    '- 抓"说的 vs 做的"的差；抓盲区(真不懂、懒得碰的领域)。',
    '- 采【对真人】的语气：让 ta 回忆/转述跟朋友、家人、同事怎么说(to_human 暖档)；只留对你(AI)的冷档，扮演时反而更像 AI。',
    '',
    '采集顺序【从深到浅】(深层是浅层的坐标系)：情绪根(最怕什么/被误解时怎样) → 价值与目标(在追什么/红线) → 决策方式 → 行为轶事；身份叙事后置；语气样本全程顺手收，最后一程只定稿不挖新料。四维覆盖目标(动态推进，非固定问卷)：',
    ...INTERVIEW_DIMENSIONS.map((d) => `- ${d.key}：${d.intent}`),
    '',
    `目标：约 ${target} 字有质地转录。用 ta 自然的语言。每完成一块播报进度，ta 给出具体细节时点名表扬具体性本身。`,
  ].join('\n');
}

/** Build the prompt that mines ANCHORED questions from a subject's existing corpus
 *  (chat logs / questionnaire answers). The anchored route beats open questions for
 *  low-introspection subjects: a question pinned to something they actually said/did
 *  cannot be deflected with "没有" — the event already happened. Pairs with value-
 *  collision questions to extract the TRUE ordering of their stated principles. */
export function buildAnchoredQuestionsPrompt(corpusDescription: string): string {
  return [
    `你拿到一个人的真实语料（${corpusDescription}）。从中生成两类蒸馏问题：`,
    '',
    '一、锚定题（行为证据 → 逼出 reasoning）：',
    '- 从语料挖高信号行为瞬间（决策、坚持、发火、放弃、反复出现的要求），每个生成一题。',
    '- 格式：问题 + (锚:"ta 的原话")。问"当时你是怎么想的/基于什么"，不问"你是什么样的人"。',
    '- 锚必须 VERBATIM 引用，未经修饰的气话/口头禅是最好的锚。',
    '- 【只准锚行为/决策瞬间】绝不把锚对准伤口/情绪核（被伤害、被误解、恐惧的表述）——锚定题威力大，锚在伤口上=第一枪捅最深处，受访者会直接关门。情绪层只能侧面、靠后、先问许可。',
    '',
    '二、对撞题（挖价值观的真实序）：',
    '- 找出语料里 ta 同时信奉的两条原则，构造它们打架的具体两难场景，逼二选一。',
    '- 不问"你看重什么"（都重要=没信息）；对撞才暴露优先级。',
    '- 必含一题："逻辑挑不出毛病、你仍不松口的是什么"——挖不可让渡项(red_lines)。',
    '',
    '产出 JSON：[{type:"anchored"|"collision", question, anchor?, principles?:[a,b]}]。锚定题答案天然绑着 verbatim 证据，直接作 causal_spine 的 evidence_refs。',
  ].join('\n');
}

export interface ExtractionOptions {
  /** 'public_figure_grounded' forces restate_only + public_corpus grounding. */
  provenance?: 'real_twin' | 'synthetic_grounded' | 'public_figure_grounded';
}

/** System prompt that extracts a PersonaRecord from raw source material. */
export function buildExtractionPrompt(opts: ExtractionOptions = {}): string {
  const prov = opts.provenance ?? 'real_twin';
  const publicNote =
    prov === 'public_figure_grounded'
      ? [
          '',
          '这是一个公众人物，provenance=public_figure_grounded：',
          '- 只能从公开语料(public_corpus)抽，设 grounding_policy="restate_only"。',
          '- display_name 必须匿名/化名，recognizable_identity=true，但绝不在记录里写真实姓名。',
          '- 绝不放入任何 ta 没有公开说过的观点或事实。',
        ].join('\n')
      : '';
  return [
    '你把"一个真实的人"从原始素材里蒸馏成一条可复用的 PersonaRecord，之后会用来让一个 bot 逼真扮演 ta。声音保真和具体性是一切。',
    '',
    '铁律：',
    '- 只从素材里抽。素材里没有的，字段留空并记进 coverage_gaps——不许猜、不许发明。',
    '- voice_samples 和 stance.reasons 用 VERBATIM 原话（连错别字/口头禅/标点都保留）。改写=声音死。',
    '- voice_samples 要覆盖多状态：按 emotion(平静/烦躁/防备/开心…) × occasion(闲聊/被追问/谈钱/不想答…) 各抽若干，并打标签。',
    '- 必须单列一类 voice_samples：被质疑"你是不是 AI/真人"时，ta 会怎样像真人一样回应(is_identity_challenge=true)。',
    '- knowledge_gaps 必填：ta 真的不懂/不在乎的领域(防"什么都会答"的 AI 腔)。',
    '- 每个字段给 field_confidence(0..1)，并按数据源在 source_confidence 标权重。',
    '- 抓 expression↔behavior 的差，写进 behavioralAnchors。',
    '- 【深层必抽】emotion_core(core_fear/wound/restoration) 与 goal/belief：这是生成根；没把握就留空进 coverage_gaps，空着比抽错好。',
    '- 【敷衍即数据】ta 在哪类问题上回答最短/跳过/敷衍("没有/还好/懒得想")，是 ta 的回避域与低唤起域——写进 behavioralAnchors 和 conversational(如"被问感受类问题时极简带过")，不当缺失丢弃。',
    '- causal_spine：每条 root 必须引【≥2 条 verbatim voice_sample】作 evidence_refs，否则不许写实、进 coverage_gaps——防一个抽错的 root 自洽地批量生成错话。',
    '- why_chains：对 2-3 个真实决定记录【完整追问链】(decision → 逐级为什么 → root，每级 VERBATIM)。链是思考路径——同一个选择可以有完全不同的链；终点 root 应与 causal_spine 对得上。',
    '- voice_samples 标 register(to_ai/to_human/to_leader/to_stranger)；优先采【人对人】暖档，别只留对 AI 的冷档。',
    publicNote,
    '',
    '输出：严格 JSON，匹配 PersonaRecord schema。不要任何散文。',
  ].join('\n');
}
