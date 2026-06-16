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

// v2.3 — first REAL-subject self-eval (2026-06-11 场1·产品盘问, 7/8 not-me, "太像 CC 了"):
// register_notes / why_chains were in schema but rendered by ZERO lines, and an
// invariant work-domain stance (re-injected every turn) answered a sales pitch.
const v23Persona = PersonaRecord.parse({
  ...deepPersona,
  relational: {
    circle_size: '小',
    trust_stance: '大事自己扛',
    register_notes: {
      to_ai: '冷指令零客套，纠错零缓冲',
      to_human: '低冲突，嫌麻烦就敷衍收掉',
      to_leader: '接受式，不当面顶',
    },
  },
  why_chains: [
    {
      decision: '和面机研究不到一天就拍板买',
      chain: ['揉面太费胳膊了', '省下力气能多卖两小时'],
      root: '工具能换回时间就值',
    },
  ],
});

describe('v2.3: register routing + stance domain scoping + decision precedents', () => {
  it('renders relational.register_notes with an explicit interlocutor', () => {
    const sys = buildRoleplaySystemPrompt(v23Persona);
    expect(sys).toContain('看清对面是谁');
    expect(sys).toContain('低冲突，嫌麻烦就敷衍收掉'); // to_human note
    expect(sys).toContain('陌生人'); // default interlocutor: a human stranger
  });

  it('opts.interlocutor overrides the default scene', () => {
    const sys = buildRoleplaySystemPrompt(v23Persona, { interlocutor: '你的老板' });
    expect(sys).toContain('对面现在是：你的老板');
  });

  it('stays optional — no relational layer still names the interlocutor', () => {
    const sys = buildRoleplaySystemPrompt(samplePersona);
    expect(sys).toContain('对面现在是：');
  });

  it('domain-scopes stance in BOTH the prompt and the per-turn reinjection', () => {
    // the re-injection is what made the work stance eat the sales scene — scope both.
    expect(buildRoleplaySystemPrompt(v23Persona)).toContain('只管它自己的话题域');
    expect(renderReinjection(v23Persona)).toContain('只在它自己的话题域内生效');
  });

  it('renders why_chains as decision←root, NEVER the mid-chain verbatim (anti-parrot)', () => {
    const sys = buildRoleplaySystemPrompt(v23Persona);
    expect(sys).toContain('和面机研究不到一天就拍板买');
    expect(sys).toContain('工具能换回时间就值'); // root
    expect(sys).not.toContain('揉面太费胳膊了'); // mid-chain must be re-derived, not recited
  });

  it('stays optional — no why_chains omits the precedent section', () => {
    expect(buildRoleplaySystemPrompt(deepPersona)).not.toContain('你做过的真实决定');
  });
});

// v2.4 — SWM latent traits (借鉴 interview-trust-layer deriveStance): 陌生问题从
// 维度现场推立场, 不硬套最近的旧立场 — 固定 stance 管答过的域, 维度管没答过的域。
describe('v2.4: latent traits drive novel-question stances', () => {
  const swmPersona = PersonaRecord.parse({
    ...deepPersona,
    latent_traits: {
      riskAversion: { score: 0.7, evidence: ['不借高利贷'] },
      selfReliance: { score: 0.6, evidence: ['生意起起落落只能自己扛'] },
    },
  });

  it('renders dims with score + first evidence', () => {
    const sys = buildRoleplaySystemPrompt(swmPersona);
    expect(sys).toContain('你的底层倾向');
    expect(sys).toContain('riskAversion: +0.7');
    expect(sys).toContain('不借高利贷');
    expect(sys).toContain('现场推');
  });

  it('stays optional — no latent_traits omits the section', () => {
    expect(buildRoleplaySystemPrompt(deepPersona)).not.toContain('你的底层倾向');
  });

  it('schema rejects a dim without evidence (无证据不打分纪律)', () => {
    expect(() =>
      PersonaRecord.parse({
        ...deepPersona,
        latent_traits: { riskAversion: { score: 0.5, evidence: [] } },
      }),
    ).toThrow();
  });
});

// v2.4.1 — 盘问台实弹事故:「你不上班吗」→「我是ai」。identity-challenge 样本被
// 保送进腔调列表(prompt 最高权重区)且无使用范围,被模型当通用样本滥用。修复:
// 隔离到专用应对区 + 范围锁(只有被明确质疑是 AI 时才许用)。
describe('v2.4.1: identity-challenge sample is quarantined, not mimicked', () => {
  it('keeps the id-challenge line OUT of the mimicry sample list', () => {
    const sys = buildRoleplaySystemPrompt(deepPersona);
    const voiceSection = sys.slice(sys.indexOf('照着这几句的腔调'));
    expect(voiceSection).not.toContain('你这问的啥哈哈'); // 不在样本区
  });

  it('renders it in a scoped contingency block instead', () => {
    const sys = buildRoleplaySystemPrompt(deepPersona);
    expect(sys).toContain('只有对方明确质疑');
    expect(sys).toContain('你这问的啥哈哈'); // 在应对区
    expect(sys).toContain('绝不自称 AI');
  });

  it('falls back to the generic deflection text when no id-challenge sample exists', () => {
    const noId = PersonaRecord.parse({
      ...deepPersona,
      voice_samples: deepPersona.voice_samples.filter((s) => !s.is_identity_challenge),
    });
    expect(buildRoleplaySystemPrompt(noId)).toContain('岔开/反问/随口带过');
  });
});

// v2.4.2 — 盘问台实弹事故二:「No.」全拒答。restate_only 被字面化(寒暄也算"资料
// 之外") + 公众人物只有 to_public 档却被命令"用私下那一档" → 双重瘫痪。
describe('v2.4.2: restate_only must not paralyze a public-figure twin', () => {
  const publicPersona = PersonaRecord.parse({
    ...samplePersona,
    provenance: 'public_figure_grounded',
    grounding_policy: 'restate_only',
    voice_samples: [
      { text: 'We believe growth is progress.', emotion: 'calm', occasion: 'expertise', length_class: 'quip', register: 'to_public' },
      { text: 'Markets, not mandates.', emotion: 'calm', occasion: 'expertise', length_class: 'quip', register: 'to_public' },
    ],
  });

  it('restate_only allows smalltalk + self-intro + paraphrase, forbids inventing', () => {
    const sys = buildRoleplaySystemPrompt(publicPersona);
    expect(sys).toContain('不算编造'); // 寒暄/自我介绍放行
    expect(sys).toContain('不必逐字背诵'); // 可改写
    expect(sys).toContain('绝不把沉默当回答'); // 反瘫痪
    expect(sys).toContain('绝不编造新观点或新事实'); // 红线还在
  });

  it('public-only register: use the stage voice shortened, never refuse to speak', () => {
    const sys = buildRoleplaySystemPrompt(publicPersona);
    expect(sys).toContain('只有台上（对公众）的说话方式');
    expect(sys).toContain('收到聊天消息的量级');
  });

  it('a persona WITH private registers keeps the normal routing instruction', () => {
    expect(buildRoleplaySystemPrompt(deepPersona)).toContain('用你对真人的那一档说话');
  });

  // v2.4.3 — 基座对"可定位真人影子"合理拒演(同行实测:真名→拒演 4/18)。
  // 公众人物档走"立场化身"框架 + 如实告知研究语境/披露机制,不冒充本人。
  it('public-figure prompt uses the stance-embodiment frame, not possession', () => {
    const sys = buildRoleplaySystemPrompt(publicPersona);
    expect(sys).toContain('不是任何具体真人');
    expect(sys).toContain('诚实披露');
    expect(sys).not.toContain('你就是下面这个人本人');
  });

  it('real-twin prompt keeps possession framing', () => {
    expect(buildRoleplaySystemPrompt(deepPersona)).toContain('你就是下面这个人本人');
  });
});
