export const article = "双评实验 · 交换答案顺序";
export const raw = [
  "我们想知道，两个回答的先后顺序会不会改变评判结果。",
  "原来的做法是把两个回答交给同一个模型，按同一份量表选出更好的那个。",
  "这次选了 20 组回答。我们保持题目、量表和模型不变，只交换 A 和 B 的展示顺序，再评一次。",
  "换回原始编号后，有 4 组的赢家变了。单次打分不足以说明结论稳定。",
  "对这 4 组，我们保留两轮结果，交由人工复核。额外的一轮评判也提高了调用成本。",
  "目前没有人工标注的标准答案，因此这次实验不能证明双评提高了准确率。",
];
export const seedTexts = [
  [
    "Agent 架构手记",
    [
      "在这套设计中，Agent 由 LLM 和 Harness 组成。",
      "LLM 负责推理和生成，Harness 负责组织模型与外部环境的交互。",
      "Harness 包含 Prompt、Tool、Skill 和 Eval。",
      "Prompt 说明目标和约束。Tool 提供可调用的操作。Skill 组织可重复执行的流程。",
    ],
  ],
  [
    "如何评估一次任务",
    [
      "Eval 按预先约定的标准检查 Agent 的行为或结果。",
      "同一任务可能有多种合理回答，需要具体说明什么是好回答。",
      "对于有明确判定条件的输出，用规则校验。对于开放式回答，可以尝试模型评判。",
      "模型评判使用同一份评分量表比较两个回答，选出更好的那个。",
    ],
  ],
  [
    "客服试点 · 方案记录",
    [
      "在客服试点中，我们采用规则校验检查必填字段，模型评判只用于比较表达质量。",
      "上线门槛必须可复现。没有采用模型单独把关，因为尚未验证评分稳定性。",
    ],
  ],
];
export function baseline(sources) {
  const ev = (doc, line) => ({
    source: sources[doc],
    line,
    quote: seedTexts[doc][1][line - 1],
  });
  const nodes = [
    ["agent", "Agent", null, 0, 1],
    ["llm", "LLM", "agent", 0, 2],
    ["harness", "Harness", "agent", 0, 2],
    ["prompt", "Prompt", "harness", 0, 4],
    ["tool", "Tool", "harness", 0, 4],
    ["skill", "Skill", "harness", 0, 4],
    ["eval", "Eval", "harness", 1, 1],
    ["rule", "规则校验", "eval", 1, 3],
    ["judge", "模型评判", "eval", 1, 4],
    ["service", "客服试点", null, 2, 1],
    ["gate", "上线门槛", "service", 2, 2],
  ].map(([key, title, parent, doc, line]) => ({
    id: "n-" + key,
    title,
    parent: parent ? "n-" + parent : null,
    kind: key === "gate" ? "decision" : key === "service" ? "project" : "topic",
    provisional: false,
    evidence: ev(doc, line),
    ...(key === "gate"
      ? {
          decision: {
            constraints: "上线门槛必须可复现",
            choice: "规则校验必填字段，模型评判仅比较表达质量",
            alternatives: [
              { option: "模型单独把关", reason: "尚未验证评分稳定性" },
            ],
          },
          evidence: ev(2, 2),
        }
      : {}),
  }));
  const claims = [
    ["agent", "定义", 0, 1],
    ["llm", "定义", 0, 2],
    ["harness", "定义", 0, 2],
    ["harness", "方法", 0, 3],
    ["eval", "定义", 1, 1],
    ["eval", "动机", 1, 2],
    ["eval", "方法", 1, 3],
    ["eval", "实践", 2, 1],
    ["rule", "适用场景", 1, 3],
    ["judge", "方法", 1, 4],
    ["judge", "实践", 2, 1],
    ["gate", "实践", 2, 2],
    ["service", "实践", 2, 1],
  ].map(([key, facet, doc, line]) => ({
    node: "n-" + key,
    facet,
    kind: "excerpt",
    text: ev(doc, line).quote,
    evidence: ev(doc, line),
  }));
  const links = ["rule", "judge"].map((key) => ({
    from: "n-gate",
    to: "n-" + key,
    type: "uses",
    reason: "客服试点区分了字段检查和表达质量。",
    evidence: ev(2, 1),
  }));
  return { reason: "建立示例中的 Agent 架构与客服实践", nodes, claims, links };
}
export function addition(source) {
  const ev = (line) => ({ source, line, quote: raw[line - 1] });
  const claims = [
    [
      "eval",
      "局限",
      "fact",
      "在双评实验里，20 组中有 4 组因展示顺序变化而改变赢家。",
      4,
    ],
    [
      "judge",
      "方法",
      "fact",
      "固定题目、量表和模型，交换两个回答的顺序再评一次，并把结果映射回原始编号。",
      3,
    ],
    [
      "judge",
      "局限",
      "fact",
      "双评需要额外调用，结果不一致的样本还需要人来复核。",
      5,
    ],
    [
      "swap",
      "原理",
      "fact",
      "只改变展示顺序，比较两次评判是否选中同一个回答。",
      3,
    ],
    [
      "eval",
      "待验证",
      "pending",
      "双评是否提高准确率？需要有人工标准答案的样本才能验证。",
      6,
    ],
  ].map(([key, facet, kind, text, line]) => ({
    node: "n-" + key,
    text,
    facet,
    kind,
    evidence: ev(line),
    scope: "本次 20 组样本",
  }));
  return {
    batch: [source],
    reason: "补充模型评判的稳定性检查，保留既有决策与未验证的问题。",
    nodes: [
      {
        id: "n-swap",
        title: "顺序交换测试",
        parent: "n-judge",
        kind: "topic",
        evidence: ev(3),
      },
    ],
    claims,
    links: [
      {
        from: "n-swap",
        to: "n-gate",
        type: "related",
        reason:
          "为重新评估客服试点的上线门槛提供测试方法。它是后来的资料，不能倒填为当时的理由。",
        evidence: ev(4),
      },
    ],
  };
}
export const examples = [
  [
    "这篇文章补充了什么？",
    "已有的“模型评判”讲了怎么选出更好的回答。新实验补上了另一个问题：调换顺序后，还会选中同一个回答吗？有 4 组发生了变化。",
    [2, 3, 4],
  ],
  [
    "会改变客服试点的决策吗？",
    "这组结果提示我们继续检查稳定性。它没有验证客服试点的数据，也没有证明双评更准确。可以先拿历史样本复测，保留原来的上线门槛。",
    [4, 6],
  ],
  [
    "接下来该验证什么？",
    "可以给一批真实样本做独立人工标注，再分别比较单评和双评的准确率、调用成本与复核量。这是一条验证建议。",
    [5, 6],
  ],
];
