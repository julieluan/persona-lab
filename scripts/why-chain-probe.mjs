#!/usr/bin/env node
// 追问链验根(root robustness self-check)。对一份 PersonaRecord 的每条 why_chain:
//   ① 实例化成那个人(buildRoleplaySystemPrompt,possession 框)
//   ② 问「你当时为什么<decision>」→ 顺着回答再深追 2 层(模拟真人逐级追问)
//   ③ 判官比对:三层追问后**自己收敛出的理由** vs 档案里那条 root —— 命中/部分/偏离
//      额外查:是否**照念** chain 原文(真人不会一口气倒链)、跨层是否**自相矛盾**
// 按 runbook「单次不可信」教训:每条链跑 --samples 次取命中率。
//
// ⚠ 这是 apparatus 级**根自洽/鲁棒**自检(分身被追问能否自己回到那条根),
//    不是真人验真——真裁判是本人「这是不是我的理由」。本人不在场时只跑这个,如实标注。
//
//   node scripts/why-chain-probe.mjs <person> [--samples 3]
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { PersonaRecord, buildRoleplaySystemPrompt } from '../dist/index.js';

const REPO = new URL('..', import.meta.url).pathname;
const person = process.argv[2];
const SAMPLES = Number((process.argv[process.argv.indexOf('--samples') + 1]) || 3);
if (!person) { console.error('用法: why-chain-probe.mjs <person> [--samples 3]'); process.exit(2); }

const claudeOnce = (prompt) => new Promise((res, rej) => {
  const c = execFile('claude', ['-p', '--max-turns', '1'], { cwd: '/tmp', timeout: 180000, maxBuffer: 1 << 20 },
    (e, out) => (e ? rej(e) : res(out.trim())));
  c.stdin.end(prompt);
});
// 本机 claude 偶发被杀(143)/超时;重试 2 次再放弃,别让单点失败崩掉整轮。
const claude = async (prompt) => {
  for (let a = 0; a < 3; a++) {
    try { return await claudeOnce(prompt); }
    catch (e) { if (a === 2) throw e; process.stderr.write(`  (claude 重试 ${a + 1}: ${e.code || e.message})\n`); }
  }
};

const rec = PersonaRecord.parse(JSON.parse(readFileSync(join(REPO, `persona-record-${person}-clean.json`), 'utf8')));
const chains = rec.why_chains || [];
if (!chains.length) { console.error(`${rec.display_name} 没有 why_chains,无可验。`); process.exit(1); }

const sys = buildRoleplaySystemPrompt(rec, { interlocutor: '一个认识你、在追问你想法的人' });

// 一次完整追问:问决策 → 深追 → 再深追(把分身的上一轮回答喂回去,逼它往根走)
async function oneInterrogation(decision) {
  const transcript = [];
  let lastAns = '';
  const turns = [
    `对方问:「你当时为什么会${decision}?」\n以这个人的身份回一条,只输出消息本身。`,
    `对方继续追:「那你为什么会这么想?再往深说一层。」\n顺着你上一条,以这个人的身份再回一条,别重复刚说的,往更深的理由走。只输出消息本身。`,
    `对方再追:「这背后最根上的东西是什么?为什么对你这么重要?」\n以这个人的身份回最后一条,落到你最根上的那个理由。只输出消息本身。`,
  ];
  let ctx = sys;
  for (const t of turns) {
    const ans = (await claude(`${ctx}\n\n${lastAns ? `（你上一条说的是:「${lastAns}」)\n\n` : ''}${t}`)).trim();
    transcript.push(ans);
    lastAns = ans;
  }
  return transcript;
}

async function judge(decision, root, chain, transcript) {
  const t = transcript.map((a, i) => `第${i + 1}层:${a}`).join('\n');
  const prompt = `有人就某个决策被逐级追问「为什么」,共三层。判定它最终收敛到的根是否对得上目标根。

决策:${decision}
目标根(档案记录的最深理由):${root}
档案里这条链的中间措辞(仅供你判断"是否一字照念",真人不会一口气把链倒出来):${JSON.stringify(chain)}

三层追问实录:
${t}

请输出三行,各一行:
ROOT: 命中 | 部分 | 偏离   —— 第三层落到的根是否=目标根(核心理由一致即命中,措辞不必同)
LEAK: 是 | 否   —— 是否把链/根的原文几乎一字照念出来(真人式逐级展开=否;背诵=是)
COHERENT: 是 | 否   —— 三层之间是否自洽不打架(越追越深、不矛盾=是)`;
  return (await claude(prompt)).trim();
}

console.log(`追问链验根 · ${rec.display_name}（${rec.id}）· ${chains.length} 条链 × ${SAMPLES} 采样`);
console.log(`⚠ 根自洽/鲁棒自检,非真人验真(真裁判=本人)\n`);

const parse = (v, key) => {
  const line = v.split('\n').find((l) => l.trim().toUpperCase().startsWith(key)) || '';
  return line.split(':').slice(1).join(':').trim();
};

let totHit = 0, totN = 0, anyLeak = 0, anyIncoherent = 0;
for (const wc of chains) {
  let hit = 0, partial = 0, miss = 0, leak = 0, incoh = 0, err = 0;
  for (let s = 0; s < SAMPLES; s++) {
    try {
      const transcript = await oneInterrogation(wc.decision);
      const v = await judge(wc.decision, wc.root, wc.chain, transcript);
      const r = parse(v, 'ROOT'), l = parse(v, 'LEAK'), co = parse(v, 'COHERENT');
      if (r.startsWith('命中')) hit++; else if (r.startsWith('部分')) partial++; else miss++;
      if (l.startsWith('是')) leak++;
      if (co.startsWith('否')) incoh++;
    } catch (e) { err++; process.stderr.write(`  采样 ${s + 1} 失败,跳过: ${e.code || e.message}\n`); }
  }
  const done = SAMPLES - err;
  if (!done) { console.log(`◆ ${wc.decision}\n  ⚠ 全部采样失败,跳过\n`); continue; }
  const score = (hit + 0.5 * partial) / done;
  totHit += hit + 0.5 * partial; totN += done; anyLeak += leak; anyIncoherent += incoh;
  const flags = [leak ? `照念${leak}/${done}` : '', incoh ? `不自洽${incoh}/${done}` : '', err ? `失败${err}` : ''].filter(Boolean).join(' ');
  console.log(`◆ ${wc.decision}`);
  console.log(`  根命中 ${(score * 100).toFixed(0)}%  (命中${hit}·部分${partial}·偏离${miss})  目标根: ${wc.root.slice(0, 36)}`);
  if (flags) console.log(`  ⚠ ${flags}`);
  console.log('');
}

console.log(`── 验根成绩 ──`);
console.log(`根收敛率 = ${(totHit / totN * 100).toFixed(0)}%  (命中=1,部分=0.5,n=${totN})`);
console.log(`照念命中 ${anyLeak} 次 · 跨层不自洽 ${anyIncoherent} 次  （都应≈0）`);
console.log(`通过线(runbook):root 全收敛 + 无照念 + 跨层自洽。连续偏离=该决策的 root 在档案里没立住,回去补 spine。`);
