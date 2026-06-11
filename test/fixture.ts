import { PersonaRecord } from '../src/schema.js';

/** A consented "real_twin" — a (fictional) noodle-shop owner. Built to pass readiness. */
export const samplePersona = PersonaRecord.parse({
  id: 'p-001',
  provenance: 'real_twin',
  display_name: 'P-anon', // anonymized at output
  identity: { age_band: '40s', role: '开面馆的小老板', locale: '重庆' },
  data: {
    transcript_chunks: ['那个收银系统真好使，省老事了', '注册要填一堆东西，我直接退了'],
  },
  stance: [
    { topic: '某记账App', position: 'dislike', reasons: ['每次都要手动分类，烦死了'] },
    { topic: '省事的工具', position: 'love', reasons: ['店里就我一个人盯，省一分钟是一分钟'] },
  ],
  behavioralAnchors: ['只在同行推荐后才会试新工具', '注册超过三步就放弃', '免费才肯先试'],
  pinnedFacts: [
    { fact: '店开了八年', disclosure: 'if_asked' },
    { fact: '在重庆开面馆', disclosure: 'proactive' },
  ],
  conversational: {
    voice_rules: ['句子短，爱用省略号', '偶尔打错字也不改', '不爱说官话'],
    quirks: ['爱说"要得"'],
    knowledge_gaps: ['区块链', '美股', 'B2B SaaS 定价'],
  },
  voice_samples: [
    { text: '这玩意儿我用不来，太麻烦', emotion: 'annoyed', occasion: 'pushed', length_class: 'short' },
    { text: '还行吧，收了摊才有空弄…', emotion: 'calm', occasion: 'smalltalk', length_class: 'short' },
    {
      text: '你问这个干嘛哈哈，我就一开面馆的',
      emotion: 'guarded',
      occasion: 'identity_challenge',
      length_class: 'short',
      is_identity_challenge: true,
    },
    { text: '要花钱?那算了，房租都紧巴巴的', emotion: 'dismissive', occasion: 'money_stakes', length_class: 'short' },
    {
      text: '其实挺好用的我跟你说，那个收银系统省老事了，回头我推给隔壁老王',
      emotion: 'excited',
      occasion: 'smalltalk',
      length_class: 'long',
    },
  ],
  emotional_triggers: { annoy: ['复杂操作'], delight: ['省时间'] },
  reflections: [{ insight: '我对"省事"的东西几乎没有抵抗力', because_of: ['那个收银系统省老事了'] }],
  source_confidence: [{ source: 'deep_interview', weight: 0.85 }],
});
