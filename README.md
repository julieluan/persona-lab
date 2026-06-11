# persona-lab

把**真人**蒸馏成**数字分身**,实例化成可被**盘问验真**的 agent,并用可复现的指标**量化 realness**。

```
真人 ──蒸馏(distill-me skill)──▶ PersonaRecord(八层人格+因果脊柱+追问链)
                                      │
客户/本人 ◀──盘问(interrogate skill)── 分身 agent
                                      │
                  评测(realness-scorecard)── 天花板 / 分层fidelity / AI-tell / 追问链
```

## 仓库结构

| 路径 | 内容 |
|---|---|
| `src/` | 核心库(零基建可测):schema(八层 PersonaRecord)· distill(反敷衍访谈协议+锚定/对撞题)· roleplay(反漂移实例化)· rag(接地检索+压力感知)· aiTellLinter(AI 腔检测)· readiness(上线 gate)· eval(三轴+2AFC)· iterate(本人评闭环) |
| `skills/distill-me/` | 自助蒸馏 skill(受访者装进自己 Claude Code,两天闭环) |
| `skills/interrogate/` | 盘问 skill(丢任何档案 JSON 即实例化开拷;答题模式带污染铁律) |
| `scripts/realness-scorecard.mjs` | 闭环评分器:25 题分层题库,一键出分 |
| `docs/` | 架构页(HTML)· 真人闭环 runbook · 合成引擎设计稿 · L1 设计源真相 |

## 快速开始

```bash
pnpm install && pnpm build && pnpm test   # 69 tests, no infra / no API keys
node scripts/realness-scorecard.mjs init  # 生成闭环数据模板
```

蒸馏一个人:把 `skills/distill-me/` 发给 ta(或 `git clone https://github.com/luanrj-ai/distill-me ~/.claude/skills/distill-me`),ta 对 Claude Code 说"蒸馏我"。

盘问一个分身:把 `skills/interrogate/` 装进你的 `~/.claude/skills/`,说"盘问 <persona-record.json>"。

## 设计要点(研究驱动)

- **register 分档**:人对 AI 是冷档、对人是暖档——只用 AI 聊天记录蒸出的分身对真人反而更像 AI。蒸馏强制采 to_human 暖档。
- **反漂移**:人格在 ~8 轮盘问后会被"带走"(Li et al. 2024)——每轮重注入不变立场+情绪根。
- **反敷衍访谈**:satisficing=能力×动机×难度;"没有/还好"三招恢复(降粒度→候选答案→量尺),绝不重复原题;伤口题前置同意+永远后置。
- **追问链(why_chains)**:选项对≠思考路径对;链的"底"必须收敛,中层措辞可漂(Nisbett & Wilson 1977)。
- **天花板归一化**:真人和自己隔天只有 ~81% 一致——fidelity 用 test-retest 天花板归一,不用裸分。
- **诚实红线**:原始日志不离受访者机器;档案本人逐块审定;real_twin/synthetic 永久硬隔离。

## 隐私

所有蒸馏产物(`persona-record-*.json` 等 8 类模式)在 `.gitignore` 中,**绝不入库**。

## License

TBD
