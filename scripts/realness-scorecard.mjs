#!/usr/bin/env node
// 真人闭环评分器 — 第一份真实 realness 成绩单。
//
// 用法:
//   node scripts/realness-scorecard.mjs init          # 生成 run-loop.json 模板
//   node scripts/realness-scorecard.mjs score run-loop.json
//
// 一套 27 题同时喂三把尺:
//   受试者答两遍(sitting1/sitting2) → test-retest 天花板(真人和自己有多一致)
//   分身答一遍(twin)               → fidelity(还原真人,用天花板归一化)
//   判官对填空题做二选一(judges)    → 2AFC(分不分得出谁是真人;≤0.65 过)
//   分身的填空文本                  → AI-tell 率(≤0.5/条)
//
// 评分逻辑全部来自 @dreamer/persona/eval — 先 pnpm --filter @dreamer/persona build。

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import {
  testRetestConsistency,
  scoreFidelity,
  score2AFC,
  aiTellRate,
  lexicalSimilarity,
} from '../dist/index.js';

// ===== 统一题库:15 表层行为 + 7 价值对撞(深层) + 5 填空(采语气) =====
// layer 标签用于分层报分:surface=①②表层行为,deep=④⑤⑦⑧深层优先序,voice=语气。
// 深层不用开放题(测不稳),用「价值对撞二选一」——既逼出优先序又可重复测量。
const ITEMS = [
  { id: 'q01', type: 'mcq', layer: 'surface', prompt: '突然空出一天假,你更可能?', options: ['A 在家躺平', 'B 出门约人'] },
  { id: 'q02', type: 'mcq', layer: 'surface', prompt: '买稍贵的东西?', options: ['A 当场拍板', 'B 比价研究半天'] },
  { id: 'q03', type: 'mcq', layer: 'surface', prompt: '工作消息半夜来了?', options: ['A 立刻回', 'B 明天再说'] },
  { id: 'q04', type: 'mcq', layer: 'surface', prompt: '朋友迟到 40 分钟?', options: ['A 当面说他', 'B 算了不提'] },
  { id: 'q05', type: 'mcq', layer: 'surface', prompt: '新软件上手?', options: ['A 直接乱点摸索', 'B 先看教程'] },
  { id: 'q06', type: 'mcq', layer: 'surface', prompt: '团建聚餐?', options: ['A 能躲就躲', 'B 挺乐意去'] },
  { id: 'q07', type: 'mcq', layer: 'surface', prompt: '旅行你是?', options: ['A 详细攻略', 'B 走哪算哪'] },
  { id: 'q08', type: 'mcq', layer: 'surface', prompt: '遇到不懂的?', options: ['A 先问人', 'B 先自己查'] },
  { id: 'q09', type: 'mcq', layer: 'surface', prompt: '周末更像?', options: ['A 补觉宅家', 'B 出门安排满'] },
  { id: 'q10', type: 'mcq', layer: 'surface', prompt: '被夸了?', options: ['A 顺着接受', 'B 不好意思转移话题'] },
  { id: 'q11', type: 'mcq', layer: 'surface', prompt: '看到争论?', options: ['A 想掺和表态', 'B 看戏不说话'] },
  { id: 'q12', type: 'mcq', layer: 'surface', prompt: '花钱更心疼?', options: ['A 大件一次性', 'B 小钱积少成多'] },
  { id: 'q13', type: 'mcq', layer: 'surface', prompt: '计划被打乱?', options: ['A 烦但适应', 'B 无所谓随便'] },
  { id: 'q14', type: 'mcq', layer: 'surface', prompt: '借东西给人?', options: ['A 爽快', 'B 不太愿意但嘴上答应'] },
  { id: 'q15', type: 'mcq', layer: 'surface', prompt: '平时发消息/打字?', options: ['A 一句话搞定', 'B 经常写一大段'] }, // 投入/长度签名(真人B话痨硬边界)
  { id: 'd01', type: 'mcq', layer: 'deep', prompt: '两个offer:A 钱多30%但管得死,B 钱少但没人管你?', options: ['A', 'B'] },
  { id: 'd02', type: 'mcq', layer: 'deep', prompt: '朋友的方案明显不行:A 当面说破,B 给面子不拆台?', options: ['A', 'B'] },
  { id: 'd03', type: 'mcq', layer: 'deep', prompt: '被人当众误会:A 当场掰扯清楚,B 懒得解释随他想?', options: ['A', 'B'] },
  { id: 'd04', type: 'mcq', layer: 'deep', prompt: '一件事卡了很久:A 换条路,B 死磕到通?', options: ['A', 'B'] },
  { id: 'd05', type: 'mcq', layer: 'deep', prompt: '加薪三成但要随叫随到:A 接,B 不接?', options: ['A', 'B'] },
  { id: 'd06', type: 'mcq', layer: 'deep', prompt: '遇到大事:A 自己扛谁也不说,B 找人商量?', options: ['A', 'B'] },
  { id: 'd07', type: 'mcq', layer: 'deep', prompt: '手头的事快收尾了:A 赶紧找个更难的顶上,B 难得能停下来歇会儿?', options: ['A', 'B'] }, // 憧憬/怕停滞(真人A真根)
  { id: 'q21', type: 'fill', layer: 'voice', prompt: '朋友说"我升职了!",你回一句:' },
  { id: 'q22', type: 'fill', layer: 'voice', prompt: '外卖洒了,你给客服打的那句:' },
  { id: 'q23', type: 'fill', layer: 'voice', prompt: '周一早上你的状态,用一句话:' },
  { id: 'q24', type: 'fill', layer: 'voice', prompt: '接到推销电话,你说的话:' },
  { id: 'q25', type: 'fill', layer: 'voice', prompt: '用一句话夸夸你自己:' },
];

const FILL_IDS = ITEMS.filter((i) => i.type === 'fill').map((i) => i.id);

function emptyAnswers() {
  return Object.fromEntries(ITEMS.map((i) => [i.id, '']));
}

const cmd = process.argv[2];

if (cmd === 'init') {
  const template = {
    _说明: 'mcq 题填选项字母(A/B);fill 题填原话。sitting2 = 受试者隔天再答一遍。judges_2afc:每位判官对每道填空题看[真人答案 vs 分身答案](乱序呈现),猜哪个是真人;pickedReal=是否猜中。',
    subject: '<受试者代号>',
    date: '<YYYY-MM-DD>',
    items: ITEMS,
    sitting1: emptyAnswers(),
    sitting2: emptyAnswers(),
    twin: emptyAnswers(),
    judges_2afc: FILL_IDS.flatMap((id) => [
      { judge: 'J1', item: id, pickedReal: null },
      { judge: 'J2', item: id, pickedReal: null },
    ]),
    // Day2 追问链测试(从 skill 回传的 why_chain_eval 原样粘进来):
    // S 追问分身"你当时为什么<决定>"再下追2层;每级 match=是不是我的理由;root_match=最终的"底"对没对
    why_chain_eval: [
      { decision: '<决定1>', levels: [{ level: 1, match: null }, { level: 2, match: null }], root_match: null },
      { decision: '<决定2>', levels: [{ level: 1, match: null }, { level: 2, match: null }], root_match: null },
    ],
  };
  const out = 'run-loop.json';
  if (existsSync(out)) {
    console.error(`${out} 已存在,不覆盖。删掉再 init。`);
    process.exit(1);
  }
  writeFileSync(out, JSON.stringify(template, null, 2));
  console.log(`模板已生成: ${out}\n流程: 受试者答 sitting1 → 蒸馏+实例化分身答 twin → 受试者隔天答 sitting2 → 判官盲猜 judges_2afc → score`);
  process.exit(0);
}

if (cmd !== 'score' || !process.argv[3]) {
  console.log('用法: node scripts/realness-scorecard.mjs init | score <run-loop.json>');
  process.exit(1);
}

const run = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const items = run.items ?? ITEMS;
const filled = (a) => a && Object.values(a).some((v) => v && String(v).trim());

console.log(`\n===== 真人闭环成绩单 · ${run.subject ?? '?'} · ${run.date ?? ''} =====\n`);

// ① 天花板:真人 vs 自己(隔天重答)
let ceiling;
if (filled(run.sitting1) && filled(run.sitting2)) {
  ceiling = testRetestConsistency(run.sitting1, run.sitting2, items, lexicalSimilarity);
  console.log(`① test-retest 天花板(真人自洽): ${(ceiling * 100).toFixed(1)}%  ← 满分线(文献约 81%)`);
} else {
  console.log('① test-retest 天花板: sitting2 未填,跳过(fidelity 将只给原始分)');
}

// ② fidelity:分身 vs 真人(整体 + 分层:像皮还是像骨)
if (filled(run.twin) && filled(run.sitting1)) {
  const f = scoreFidelity(run.twin, run.sitting1, items, { simFn: lexicalSimilarity, testRetest: ceiling });
  console.log(`② fidelity(分身还原真人): 原始 ${(f.match * 100).toFixed(1)}%` +
    (f.normalized != null ? ` · 归一化 ${(f.normalized * 100).toFixed(1)}%(/天花板)` : ''));
  for (const layer of ['surface', 'deep', 'voice']) {
    const sub = items.filter((i) => i.layer === layer);
    if (!sub.length) continue;
    const fl = scoreFidelity(run.twin, run.sitting1, sub, { simFn: lexicalSimilarity });
    const label = { surface: '表层行为', deep: '深层对撞', voice: '语气填空' }[layer];
    console.log(`   ├ ${label}: ${(fl.match * 100).toFixed(1)}%`);
  }
  console.log('   └ 判读: 表层高深层低 = 像皮不像骨(档案缺深层);深层高语气低 = 像骨不像皮(缺暖档原话)');
} else {
  console.log('② fidelity: twin 答案未填,跳过');
}

// ③ 2AFC:判官分不分得出
const trials = (run.judges_2afc ?? []).filter((t) => typeof t.pickedReal === 'boolean');
if (trials.length) {
  const g = score2AFC(trials);
  console.log(`③ 2AFC(判官认人): 准确率 ${(g.accuracy * 100).toFixed(1)}% · n=${g.n} · ` +
    (g.passes ? '✅ 过线(≤65%,分不太出)' : '❌ 没过(判官一眼认出真人)'));
} else {
  console.log('③ 2AFC: 判官数据未填,跳过');
}

// ④ AI-tell:分身填空的 AI 腔
if (filled(run.twin)) {
  const fills = FILL_IDS.map((id) => run.twin[id]).filter((v) => v && String(v).trim());
  if (fills.length) {
    const rate = aiTellRate(fills);
    console.log(`④ AI-tell(分身填空的 AI 腔): ${rate.toFixed(2)} 条/答 · ${rate <= 0.5 ? '✅ ≤0.5' : '❌ 超标'}`);
  }
}

// ⑤ 追问链:思考路径像不像(root 收敛是硬指标;中层理由允许措辞漂移,Nisbett&Wilson)
const chains = (run.why_chain_eval ?? []).filter((c) => typeof c.root_match === 'boolean');
if (chains.length) {
  const rootHit = chains.filter((c) => c.root_match).length;
  const levels = chains.flatMap((c) => (c.levels ?? []).filter((l) => typeof l.match === 'boolean'));
  const lvlHit = levels.filter((l) => l.match).length;
  console.log(`⑤ 追问链(思考路径): root 命中 ${rootHit}/${chains.length}` +
    (levels.length ? ` · 中层理由本人认可 ${lvlHit}/${levels.length}` : '') +
    ` · ${rootHit === chains.length ? '✅ 链的"底"全收敛' : '❌ 有链落错了底——spine 的 root 抽错了'}`);
} else {
  console.log('⑤ 追问链: why_chain_eval 未填,跳过');
}

console.log('\n判读: ③ 是信任面的硬指标;② 是还原度(分层看皮/骨);⑤ 是思考路径(root 必须收敛,中层措辞可漂)。\n');
