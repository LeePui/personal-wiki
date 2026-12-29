import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { growNewBranch } from "../src/automation.ts";
import { Wiki } from "../src/store.ts";
import { pathOf, replaced } from "../src/model.ts";
import { queue, collect } from "../src/vault.ts";
import { localPlan } from "../src/local.ts";
import { answer, planSources, type Model } from "../src/planner.ts";
import { semantic, ollama } from "../src/provider.ts";

function fixture(context: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wiki-bench-"));
  const wiki = new Wiki(dir, true);
  context.after(() => {
    wiki.db.close();
    rmSync(dir, { recursive: true });
  });
  const add = (body: string, path = "实验.md") =>
    collect(wiki, [{ path, body }]).ids[0];
  return { wiki, add };
}
test("explicit auto-write only accepts isolated new branches and leaves updates for review", async (context) => {
  const { wiki, add } = fixture(context);
  const source = add(
    "Agent = LLM + Harness\nHarness 包含 Prompt、Tool、Skill 和 Eval。",
  );
  const created = await growNewBranch(wiki, [source]);
  assert.ok("revision" in created);
  const state = wiki.current().state;
  const leaf = state.nodes.find((item) => item.title === "Eval")!;
  assert.equal(pathOf(state, leaf.id), "Agent → Harness → Eval");
  const repeat = await growNewBranch(wiki, [source]);
  assert.ok("message" in repeat);
  const update = add(
    "# Eval\n方法：检查响应结构。\n局限：无法判断回答是否有帮助。\n待验证：人工复核是否有用？",
  );
  const review = await growNewBranch(wiki, [update]);
  assert.ok("manual" in review);
  assert.deepEqual(
    review.plan.claims.map((item) => item.facet),
    ["方法", "局限", "待验证"],
  );
  assert.equal(wiki.current().base, 1);
  wiki.decide(review.token);
  const second = add("Eval 包含模型评判。");
  const branch = await growNewBranch(wiki, [second]);
  assert.ok("manual" in branch);
  assert.equal(wiki.current().base, 2);
});
test("auto model cannot overwrite decisions or convert suggestions into personal opinions", async (context) => {
  const { wiki, add } = fixture(context);
  const id = add("选择本机存储。");
  const model: Model = async (input) =>
    input.task === "discover"
      ? { terms: ["存储"] }
      : {
          reason: "选择",
          nodes: [
            {
              id: "n-choice",
              kind: "decision",
              parent: null,
              title: "存储位置",
              ref: "S1L1",
              decision: {
                constraints: "单机",
                choice: "本机存储",
                alternatives: [],
              },
            },
          ],
        };
  const result = await growNewBranch(wiki, [id], model);
  assert.ok("manual" in result);
  assert.equal(wiki.current().base, 0);
  await assert.rejects(
    planSources(wiki, [id], async (input) =>
      input.task === "discover"
        ? { terms: ["存储"] }
        : {
            reason: "猜测",
            claims: [
              {
                node: "n-choice",
                kind: "judgment",
                facet: "个人理解",
                text: "应当本机存储",
                ref: "S1L1",
              },
            ],
          },
    ),
    /个人理解/,
  );
});
test("no headings: discover a short path, insert a module, reject then apply and restore", (context) => {
  const { wiki, add } = fixture(context);
  const first = add("相机使用间隔拍摄。");
  assert.deepEqual(queue(wiki), [first]);
  const draft = localPlan(wiki, [first]);
  assert.ok("token" in draft);
  wiki.decide(draft.token);
  assert.deepEqual(queue(wiki), []);
  const leaf = wiki
    .current()
    .state.nodes.find((item) => item.title === "间隔拍摄")!;
  assert.equal(pathOf(wiki.current().state, leaf.id), "相机 → 间隔拍摄");
  const second = add("相机下设拍摄模式。间隔拍摄与连拍都归入拍摄模式。");
  const update = localPlan(wiki, [second]);
  assert.ok("token" in update);
  assert.equal(
    update.paths.find((item) => item.id === leaf.id)?.to,
    "相机 → 拍摄模式 → 间隔拍摄",
  );
  wiki.decide(update.token, "未核对");
  assert.equal(wiki.current().base, 1);
  assert.deepEqual(queue(wiki), [second]);
  assert.equal(wiki.source(first).version, 1);
  wiki.decide(wiki.preview({ ...update.plan, reason: "核对完毕" }).token);
  assert.equal(
    pathOf(wiki.current().state, leaf.id),
    "相机 → 拍摄模式 → 间隔拍摄",
  );
  wiki.restore(1, 2);
  assert.equal(pathOf(wiki.current().state, leaf.id), "相机 → 间隔拍摄");
  assert.deepEqual(queue(wiki), [second]);
});
test("opposite claims coexist until a cited revision is approved", (context) => {
  const { wiki, add } = fixture(context);
  const first = add("网关支持断网缓存。");
  const plan = localPlan(wiki, [first]);
  assert.ok("token" in plan);
  wiki.decide(plan.token);
  const second = add("网关不支持断网缓存。");
  const draft = localPlan(wiki, [second]);
  assert.ok("token" in draft);
  assert.equal(draft.plan.claims[0].revision, "disputes");
  assert.equal(draft.plan.claims[0].compares?.source, first);
  wiki.decide(draft.token);
  const old = wiki.current().state.claims[0];
  assert.ok(!replaced(wiki.current().state, old));
  const third = add("版本三已取消缓存。");
  const review = wiki.preview({
    workspace: wiki.workspace,
    base: 2,
    reason: "新版本",
    claims: [
      {
        node: old.node,
        text: "取消缓存",
        kind: "fact",
        scope: "v3",
        evidence: { source: third, line: 1, quote: "取消缓存" },
        revision: "replaces",
        compares: old.evidence,
      },
    ],
  });
  wiki.decide(review.token);
  assert.ok(replaced(wiki.current().state, old));
  assert.ok(!replaced(wiki.current(1).state, old));
});
test("reuse across topics, reject unknown refs, retrieve scoped context and cite answers", async (context) => {
  const { wiki, add } = fixture(context);
  const first = add("相机使用断点续传。");
  const other = add("厨房包含地柜。", "不相关.md");
  const initial = localPlan(wiki, [first, other]);
  assert.ok("token" in initial);
  wiki.decide(initial.token);
  const leaf = wiki
    .current()
    .state.nodes.find((item) => item.title === "断点续传")!;
  const later = add("巡检服务在中断后从最近确认位置传输。", "实践.md");
  let retries = 0;
  const model: Model = async (input) => {
    if (input.task === "discover" || input.task === "query")
      return { terms: ["断点续传"] };
    assert.ok(!JSON.stringify(input).includes("厨房"));
    if (input.task === "answer")
      return { answer: "见相机实现 [E1]", refs: ["E1"] };
    assert.ok(JSON.stringify(input.entries).includes(leaf.id));
    return {
      reason: "同一恢复策略",
      nodes: [
        {
          id: "n-site",
          title: "巡检服务",
          kind: "topic",
          parent: null,
          ref: retries++ ? "S1L1" : "S9L1",
        },
      ],
      links: [
        {
          from: "n-site",
          to: leaf.id,
          type: "uses",
          reason: "中断后继续",
          ref: "S1L1",
        },
      ],
    };
  };
  const draft = await planSources(wiki, [later], model);
  assert.ok("token" in draft);
  assert.equal(retries, 2);
  assert.equal(wiki.current().base, 1);
  wiki.decide(draft.token);
  assert.equal(wiki.current().state.links.at(-1)?.to, leaf.id);
  const result = await answer(wiki, "中断后如何继续？", model);
  assert.equal(result.citations[0].source, first);
  await assert.rejects(
    () =>
      answer(wiki, "断点续传", async (input) =>
        input.task === "query"
          ? { terms: ["断点续传"] }
          : { answer: "见 [E99]", refs: ["E99"] },
      ),
    /超出/,
  );
});
test("semantically uncertain text stays available for later review", (context) => {
  const { wiki, add } = fixture(context);
  const first = add("是否应该使用短连接？");
  const plan = localPlan(wiki, [first]);
  assert.ok("message" in plan);
  assert.equal(wiki.current().base, 0);
  assert.deepEqual(queue(wiki), [first]);
});
test("local generation and embedding adapters parse responses and reuse cached documents", async (context) => {
  const { wiki, add } = fixture(context);
  const initial = localPlan(wiki, [add("相机使用断点续传。")]);
  assert.ok("token" in initial);
  wiki.decide(initial.token);
  const lengths: number[] = [];
  const generate = ollama("local", async (path) => {
    assert.equal(path, "generate");
    return { response: '{"terms":["相机"]}' };
  });
  assert.deepEqual(await generate({ task: "query" }), { terms: ["相机"] });
  const state = wiki.current().state;
  const request = async (path: string, body: object) => {
    assert.equal(path, "embed");
    const { input } = body as { input: string[] };
    lengths.push(input.length);
    return {
      embeddings: input.map((text) =>
        text.startsWith("相机") ? [0, 1] : [1, 0],
      ),
    };
  };
  const first = await semantic(wiki, state, ["继续传输"], "local", request);
  assert.equal(
    first[0].id,
    state.nodes.find((node) => node.title === "断点续传")?.id,
  );
  await semantic(wiki, state, ["恢复传输"], "local", request);
  assert.deepEqual(lengths, [2, 1, 1]);
});
