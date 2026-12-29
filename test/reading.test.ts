import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wiki } from "../src/store.ts";
import { discuss, synthesize } from "../src/reading.ts";
import { provider } from "../src/planner.ts";
import { localPlan } from "../src/local.ts";

function setup(context: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "reading-"));
  const wiki = new Wiki(dir, true);
  context.after(() => {
    wiki.db.close();
    rmSync(dir, { recursive: true });
  });
  const previous = wiki.capture(
    "# 模型评判\n对两个答案使用同一量表打分。",
    "初稿.md",
  );
  const plan = localPlan(wiki, [previous.id]);
  assert.ok("token" in plan);
  wiki.decide(plan.token);
  const node = wiki.current().state.nodes[0].id;
  const source = wiki.capture(
    "交换顺序复测。\n\n20 组样本有 4 组改变赢家，缺少人工标注。",
    "复测.md",
  ).id;
  const request = {
    source,
    node,
    question: "新实验能说明双评更准确吗？",
    history: [],
  };
  return { wiki, request, node, source };
}
test("reading binds replies to the selected snapshot and rejects invented references", async (context) => {
  const { wiki, request, source } = setup(context);
  const result = await discuss(wiki, request, async (input) => {
    assert.match(JSON.stringify(input.entries), /对两个答案/);
    return { answer: "仍需验证 [L3]", refs: ["E1", "L3"] };
  });
  assert.equal(result.citations.length, 2);
  assert.equal(result.citations[1].evidence.source, source);
  for (const refs of [["E1"], ["L2"], ["L0"], ["L3", "E55"]])
    await assert.rejects(
      discuss(wiki, request, async () => ({ answer: "测试", refs })),
    );
  await assert.rejects(
    discuss(wiki, request, async () => ({
      answer: "错误 [L99]",
      refs: ["L1"],
    })),
    /超出/,
  );
  assert.equal(wiki.current().base, 1);
});
test("synthesis is a reviewed inference backed by multiple snapshots", async (context) => {
  const { wiki, node, source } = setup(context);
  wiki.decide(
    wiki.preview({
      workspace: wiki.workspace,
      base: 1,
      reason: "补充",
      claims: [
        {
          node,
          kind: "fact",
          facet: "局限",
          text: "有四组改变赢家",
          evidence: { source, line: 3, quote: "4 组改变赢家" },
        },
      ],
    }).token,
  );
  const plan = await synthesize(wiki, node, async (input) => {
    assert.match(JSON.stringify(input.claims), /局限/);
    return { text: "评判结果可能随顺序变化。", refs: ["E2", "E3"] };
  });
  assert.equal(wiki.current().base, 2);
  assert.equal(plan.plan.claims[0].kind, "inference");
  assert.equal(plan.plan.claims[0].support?.[0].source, source);
  wiki.decide(plan.token);
  assert.equal(wiki.current().state.claims.at(-1)?.facet, "综合理解");
  await assert.rejects(
    synthesize(wiki, node, async () => ({ text: "无效", refs: ["E99"] })),
    /越界/,
  );
});
test(
  "live model reads a new article and synthesizes prior knowledge",
  { skip: process.env.WIKI_LIVE !== "1" },
  async (context) => {
    const { wiki, node, request, source } = setup(context);
    const response = await discuss(wiki, request, provider());
    console.log(response.answer);
    assert.ok(
      response.citations.some((item) => item.evidence.source === source),
    );
    const draft = await synthesize(wiki, node, provider());
    assert.equal(draft.plan.claims[0].kind, "inference");
    console.log(draft.plan.claims[0].text);
  },
);
