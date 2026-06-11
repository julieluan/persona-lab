# L1 — 访谈 & 人格/Realness 层 设计源真相 (v0.1)

> 状态：设计稿（source of truth for L1）。范围**只**含 L1，本轮**显式忘掉 L2（多 agent 预测引擎）**——L2 只作为 L1 的下游消费者出现，不在本文设计。
> 产品语境：一个**多 agent 预测「广告/产品发布效果」**的产品。L1 不负责"算预测"，它负责**让预测背后的人可信**——把真实的人蒸进系统、据此造出可信的"假人"、再让客户能亲自盘问验真。
> 命名沿用 dreamer 切法：**L1 = 访谈/人格层**，**L2 = 预测引擎**（本文之外）。
> 参考：`interview-trust-layer-prd.html`（选择性采纳，见 §7）。

---

## 0. 一句话定位

**L1 把"真人 → 样本 → 假人 → 被盘问验真"接成一个闭环。它的唯一北极星是 Realness：盘问背后的 agent 时，它像具体的人而不像 AI。** Realness 不达标，L2 的预测数字再准也没人信。

```
真人 ──①蒸馏访谈──▶ PersonaRecord(接地样本) ──②造假人──▶ 合成 agent 群
                                                              │
                                              (L2 预测广告效果 · 本文之外)
                                                              │
客户 ──③盘问访谈──▶ realness 判定 ──▶ 信/不信 ──(④反馈)──▶ 改进样本/红队
```

---

## 1. 范围与非目标

**L1 交付（本文设计）**
| 编号 | 模块 | 说明 |
|---|---|---|
| ① | **蒸馏访谈**（ingest interview） | AI 访问一个真实普通人，把 ta 接地、结构化成 `PersonaRecord` |
| ② | **假人设计**（persona synthesis） | 从一批 `PersonaRecord` 派生出合成 agent 的人格 + 行为锚点 |
| ③ | **盘问访谈**（interrogation） | 客户 1:1 盘问单个 agent，agent 解压态对话、反 AI 腔、立场稳定 |
| ★ | **Realness Eval Harness** | 北极星的测量 + 红队闭环（一等交付物，见 §5） |

**显式非目标（本轮不做）**
- ❌ **L2 多 agent 预测引擎**（人群→广告效果的数学本体）——忘掉，只留接缝（§6）。
- ❌ 真人路由 / 接通真实受访者（PRD 的 L3）。
- ❌ 大规模（10 万 agent）。先 100–500 个。
- ❌ 把蒸馏/盘问做成自动跑研究出报告的形态。

---

## 2. 核心数据契约：`PersonaRecord`

一个 agent 的全部"人味"都压在这里。**①蒸馏的产出 = ②造假人的输入 = ③盘问的运行时底座**，三处共用一张 schema（避免耦合债）。

```ts
interface PersonaRecord {
  id: string;
  provenance: 'real_twin' | 'synthetic_grounded';   // 诚实红线：内部必须分清（§7）

  // —— 四层接地数据（盘问时 RAG 检索的源）——
  identity: { display_name: string; age_band: string; role: string; locale: string; /* 风格化，不指向具体真人 */ };
  data: {                       // ①蒸馏 + 社媒采集得到的原始接地素材（脱敏后）
    transcript_chunks: string[]; // 逐字稿片段（real_twin）
    artifacts: string[];         // 社媒/作品片段（synthetic_grounded）
  };

  // —— 立场 & 行为锚点（耦合的命门，§4）——
  stance: {
    topic: string;              // 例：对「某广告/产品」的态度
    position: 'love'|'like'|'neutral'|'dislike'|'reject';
    reasons: string[];          // 有生活质地的具体理由（非抽象论点）
  }[];
  behavioralAnchors: string[];  // "我会/不会做什么"的固定动作锚（决定预测时的行为，也决定盘问时的话术）
  pinnedFacts: string[];        // 跨会话绝不可矛盾的事实（一致性测量对象）

  // —— 解压态对话人格 ——
  conversational: { voice: string; quirks: string[]; knowledge_gaps: string[] /* 该自然说"没想过"的领域 */ };

  // —— 预留给 L2 耦合（本轮只写不读）——
  stanceCache?: Record<string, unknown>;   // 立场的可被预测引擎消费的压缩态
  consistencyChecksum?: string;            // 立场指纹，防漂移
}
```

> **为什么 MVP 就写 `stanceCache` / `behavioralAnchors`**：PRD 的"耦合债"是对的——立场必须**第一天就固化**，否则 L2 接入时盘问立场和预测立场会打架、返工。本轮不接 L2，但字段先建好、蒸馏时就填。

---

## 3. ① 蒸馏访谈（把真人蒸进系统）

**目标**：不是评判这个人，而是**忠实地捕获 ta**——立场、理由、生活质地、行为倾向、知识盲区——接地到可检索的数据。

**可直接复用 dreamer 现成 L1 引擎的骨架**（`apps/worker/src/jobs/interviewAgent.ts` 的 `stepInterview`）：
| 复用 | 改造 |
|---|---|
| 动态访谈状态机（OPENING/ANSWER 单步推进、durable job） | 保留 |
| `[founder-data]` 注入防御 → 改成 `[subject-data]` | 受访者文本同样当数据不当指令 |
| pgvector 取证 + `interview_turn`/session 持久化 | 保留（这里"证据"= ta 之前说过的话，做**自洽**检查） |
| deterministic replay（`llmOverride`） | 保留，给 Eval 用 |
| **forcing topics / 反谄媚 / grader 打分** | **丢弃**——蒸馏不评判。换成**人格抽取 rubric** |

**新的"人格抽取"目标**（取代原 6 个 forcing topics）：每轮访谈推进直到覆盖——
1. `stance`：对目标对象的真实态度 + **有质地的理由**（"因为我家三个娃，省下的 20 分钟是真的命" 而非 "提升效率"）。
2. `behavioralAnchors`：具体会/不会做什么（"我只在朋友推荐后才会试新 app"）。
3. `pinnedFacts`：身份/经历里不可矛盾的硬事实。
4. `knowledge_gaps`：ta 该自然不懂的领域（盘问时"不知道"才像真人）。

**产出**：一条 `PersonaRecord`（`provenance: 'real_twin'`），立场/锚点当场固化。

---

## 4. ② 假人设计 + 耦合命门

从一批 `PersonaRecord` 派生合成 agent。**铁律：被③盘问的那个 agent，必须就是参与 L2 预测的那个 agent——共享同一套 `stance` / `behavioralAnchors`。** 否则盘问的是"旁边挂的会聊天的客服"，realness 再高也是假信任。

- **真孪生（real_twin）**：1:1 来自一次蒸馏访谈，最高保真。
- **合成接地（synthetic_grounded）**：从多条 `PersonaRecord` 的分布里采样新组合 + 社媒素材接地，扩量到 100–500，但**每个合成体的立场/锚点仍指向真实素材**，不是凭空生成。

> 盘问时 agent 说的"为什么喜欢"，必须能溯源到它 `stance.reasons` / `data`；它的行为表态必须和 `behavioralAnchors` 一致——这条一致性正是 §5 的测量对象，也是将来 L2 预测可信的根。

---

## 5. ③ 盘问访谈 + ★ Realness Eval Harness（北极星）

### 盘问运行时
把一个 `PersonaRecord` 实例化成会聊天的 agent：
- **解压态人格 prompt** + **自身数据 RAG**（只检索它自己的 `data`，答自身数据外的问题自然说"没想过/不知道"，**绝不编造**）。
- **固定立场 + 跨会话记忆**（`pinnedFacts` 注入，`memoryLog` 续接）。
- **反 AI 腔规则**：禁对称要点列表、禁"作为 AI"、禁过度礼貌/完美语法/秒回长段、要有知识盲区。
- 多轮、无脚本、可被打断质疑；用户可随时点"我觉得你是 AI"触发判别。

### Realness Eval Harness —— 一等交付物（"Eval 即产品"）
没有它，这个产品无法证明自己成立。四件套：
1. **类图灵判别测试（北极星测量）**：招募怀疑者，聊 ≥10 轮后猜真人/AI。**混入真人对照组**。指标 = 判别准确率：agent 组 **≤65% 过 MVP**，≤58% 过 v1.1（50% = 纯猜）。上线前过测，每周抽样防回归。
2. **AI-tell 红队清单**（自动+人工）：扫对称列表 / "作为 AI" / 过度礼貌 / 完美语法 / 秒回 / 无盲区。命中 ≤0.5 次/会话。
3. **一致性回归（穿帮探针）**：反复换角度问背景/立场，检 `pinnedFacts` 矛盾、立场翻转率 ≤5%。
4. **接地/幻觉测试**：抽样断言可溯源到自身 `data` ≥80%，编造具体事实 ≤2%。

> 这四件套里 **2/3/4 可做成确定性自动评测**（不需要人，可 vitest），**1 需要真 LLM 对话 + 真人样本**。建议先把 2/3/4 搭起来当 CI gate，1 作为上线前的人工 gate。

---

## 6. 与 L2 的接缝（本轮只留口、不接）

- L2 消费 `PersonaRecord.stanceCache` / `behavioralAnchors` 当人群行为先验——正是 dreamer sim 里 `population_prior.source: 'memory_derived'` 那个口子（已存在）。本轮**只写不读**。
- **双 gate 分工**（别混淆）：
  - **Realness Eval（本文）** → 管"用户信不信"（信任面）。
  - **back-test gate（L2 侧）** → 管"该不该信"（预测效度）。
  - 两条线独立，都绿才是真可信。**最大失败模式 = 为过 Realness 把 agent 调得越来越会聊、却和预测脱钩。**

---

## 7. 诚实红线 & 隐私（产品级，不可含糊）

- agent 是 `synthetic_grounded` 还是 `real_twin` **内部必须清晰**；**绝不可向用户谎称某 agent 就是某个特定真人**。用户问"你是真人吗"的默认应答策略 **MVP 必须定死一个**（产品+法务共定），不能含糊。
- **①蒸馏的真人数据**：须明确知情同意"用于生成可被公众对话的数字分身"；社媒采集须脱敏。
- 客户③盘问的对话留存 + 用于 Eval 的授权，ToS 覆盖。

## 7'. 对 PRD 的选择性取舍

**采纳**：Realness 当北极星、Eval Harness 一等交付、四件套测量、`stanceCache` 早写防耦合债、诚实红线、小批量高门槛 gate。
**拒绝/降级**：① 把"判别 ≤65%"当**唯一**成功标准——它只测信任面，必须配 §6 的预测效度 gate；② PRD 的 L1/L2/L3 编号（与本文 L1=访谈层冲突，本文按 dreamer 切法）；③ 大规模/Researcher 自动研究/群访等高级形态（v2+）。

---

## 8. 分期 Roadmap

| 版本 | L1 范围 | 退出标准 |
|---|---|---|
| **MVP** | ①蒸馏访谈（复用 dreamer L1 骨架）+ `PersonaRecord` + ③盘问运行时 + Eval Harness 的 2/3/4 自动测 | 中位 agent 判别 ≤65%；一致性 ≥95%；接地 ≥80% |
| **v1.1** | 真人对照组判别测试（北极星 1）+ 扩到 ~数千 + 启用 `stanceCache` 接 L2 | 判别 ≤58%；盘问立场与预测数字一致 |
| **v2.0** | 真人路由（接通受访者）+ 自动研究形态 | 信任阶梯贯通 |

---

## 9. 待定（需你拍板）

1. **蒸馏访谈**直接 fork dreamer 现有 L1 引擎改造，还是另起一套？（建议 fork——状态机/注入防御/durable/replay 都现成）
2. **盘问 agent 的基座模型**：MiniMax（仓库现有）还是 Claude Opus/Sonnet（PRD 倾向，realness 更强）？
3. **③盘问**先做 **CLI/无 UI 的对话 + 自动 Eval**，还是直接上 C 端 1:1 UI？
4. `PersonaRecord` 字段是否齐了你心里的"人味"？尤其 `behavioralAnchors` 的粒度。

*本文是 L1（访谈 & 人格/realness 层）的设计源真相。L2 预测引擎本轮显式不设计，仅留 §6 接缝。*
