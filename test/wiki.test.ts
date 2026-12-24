import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { Wiki } from "../src/store.ts";
import { ask } from "../src/agent.ts";
import { exportVault, review, search, show, suggest } from "../src/views.ts";

function setup(context: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wiki-"));
  const wiki = new Wiki(dir, true);
  context.after(() => {
    wiki.db.close();
    rmSync(dir, { recursive: true });
  });
  const file = join(dir, "sample.txt");
  const add = (body: string) => {
    writeFileSync(file, body);
    return String(wiki.ingest(file).id);
  };
  const first = String(wiki.ingest("examples/first.md").id);
  const plan = suggest(wiki, first).plan;
  const [root, leaf] = plan.nodes;
  const evidence = root.evidence;
  return { wiki, dir, add, plan, first, root, leaf, evidence };
}

test("CLI: grow, reject, revise, apply, restore, preserve old ID and sources", (context) => {
  const { dir, first } = setup(context);
  const run = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ["src/cli.ts", dir, ...args], {
        encoding: "utf8",
      }),
    );
  const one = run("suggest", first);
  const key = one.plan.nodes[1].id;
  run("apply", one.token);
  const second = run("ingest", "examples/second.md");
  const next = run("suggest", second.id);
  assert.equal(
    next.paths.find((item: { id: string }) => item.id === key).to,
    "智能眼镜 → 数据同步 → 断点续传",
  );
  run("reject", next.token, "需核对");
  assert.equal(run("show", key).path, "智能眼镜 → 断点续传");
  assert.equal(run("search", "重复分片").hits.length, 1);
  const revised = join(dir, "plan.json");
  writeFileSync(
    revised,
    JSON.stringify({ ...next.plan, reason: "已核对传输范围" }),
  );
  run("apply", run("preview", revised).token);
  assert.equal(run("show", key).claims.length, 2);
  const output = join(dir, "vault");
  run("export", output);
  assert.match(readFileSync(join(output, key + ".md"), "utf8"), /数据同步/);
  run("restore", "1", "2");
  assert.equal(run("show", key).claims.length, 1);
  assert.equal(run("history").length, 4);
  assert.equal(run("show", second.id).version, 1);
  assert.ok(run("schema").properties.nodes);
});

test("deduplicate content, keep old versions, short Chinese queries", (context) => {
  const { add, wiki } = setup(context);
  const old = add("恢复进程");
  assert.equal(add("恢复进程"), old);
  assert.equal(wiki.source(add("恢复任务")).version, 2);
  assert.equal(wiki.source(old).body, "恢复进程");
  assert.equal(search(wiki, "恢复").hits.length, 3);
  assert.equal(review(wiki).inbox.length, 3);
});
test("invalid edits leave state intact", (context) => {
  const { wiki, plan, root, leaf, evidence } = setup(context);
  const before = wiki.current();
  assert.throws(
    () =>
      wiki.preview({
        ...plan,
        moves: [{ id: root.id, from: null, to: leaf.id, evidence }],
      }),
    /成环/,
  );
  assert.throws(
    () =>
      wiki.preview({
        ...plan,
        links: [
          {
            from: root.id,
            to: "n-missing",
            type: "uses",
            reason: "test",
            evidence,
          },
        ],
      }),
    /不存在/,
  );
  assert.throws(
    () =>
      wiki.preview({
        ...plan,
        edits: [{ id: root.id, aliases: [leaf.title] }],
      }),
    /歧义/,
  );
  assert.throws(
    () => wiki.preview({ ...plan, workspace: crypto.randomUUID() }),
    /工作区/,
  );
  assert.throws(
    () =>
      wiki.preview({
        ...plan,
        nodes: [{ ...root, evidence: { ...evidence, quote: "错误引文" } }],
      }),
    /引文/,
  );
  assert.deepEqual(wiki.current(), before);
});
test("stale review rolls back, locked descendants block parent rename", (context) => {
  const { wiki, plan, leaf, root } = setup(context);
  const stale = wiki.preview(plan);
  const chosen = wiki.preview({
    ...plan,
    edits: [{ id: leaf.id, locked: true }],
  });
  wiki.decide(chosen.token);
  assert.throws(() => wiki.decide(stale.token), /过期/);
  assert.throws(() => wiki.decide(chosen.token), /已处理/);
  assert.throws(
    () =>
      wiki.preview({
        workspace: wiki.workspace,
        base: 1,
        reason: "改名",
        edits: [{ id: root.id, title: "眼镜" }],
      }),
    /锁定/,
  );
  assert.equal(wiki.current().base, 1);
});
test("decision evidence, reverse link, unknown rationale, conflicting result", (context) => {
  const { wiki, plan, add, leaf, dir } = setup(context);
  const quote = "野外无网，选择本地队列。备选为实时上传和批量同步。";
  const evidence = { source: add(quote), line: 1, quote };
  const node = {
    id: "n-choice",
    title: "巡检上传",
    kind: "decision",
    parent: null,
    evidence,
    date: "2026-01-01",
    decision: {
      constraints: "野外无网",
      choice: "本地队列",
      alternatives: [{ option: "批量同步" }],
    },
  };
  const links = [
    {
      from: leaf.id,
      to: node.id,
      reason: "支持续传",
      type: "informs",
      evidence,
    },
  ];
  assert.throws(
    () =>
      wiki.preview({
        ...plan,
        nodes: [
          {
            ...node,
            decision: {
              ...node.decision,
              alternatives: [{ option: "批量同步", reason: "成本高" }],
            },
          },
        ],
      }),
    /未选理由/,
  );
  wiki.decide(
    wiki.preview({ ...plan, nodes: [...plan.nodes, node], links }).token,
  );
  assert.equal(show(wiki.current().state, node.id).links.length, 1);
  assert.equal(
    ask(wiki, "当时为什么没有选择批量同步？").results[0].alternatives?.[0]
      .reason,
    "未知",
  );
  const later = "断网后部分分片没有恢复";
  wiki.decide(
    wiki.preview({
      workspace: wiki.workspace,
      base: 1,
      reason: "实测",
      claims: [
        {
          node: leaf.id,
          kind: "conflict",
          text: later,
          evidence: { source: add(later), line: 1, quote: later },
        },
      ],
    }).token,
  );
  assert.equal(review(wiki).attention.length, 1);
  assert.equal(show(wiki.current().state, leaf.id).claims.length, 2);
  assert.deepEqual(wiki.current(1).state.nodes, wiki.current().state.nodes);
  const output = join(dir, "out");
  exportVault(wiki, output);
  assert.match(
    readFileSync(join(output, "n-choice.md"), "utf8"),
    /未选理由 未知/,
  );
  assert.throws(() => exportVault(wiki, output), /EEXIST/);
});
test("independent roots and aliases in either order", (context) => {
  for (const order of [
    ["沙箱", "家装"],
    ["家装", "沙箱"],
  ]) {
    const { add, wiki, plan, leaf } = setup(context);
    wiki.decide(
      wiki.preview({ ...plan, edits: [{ id: leaf.id, aliases: ["续发"] }] })
        .token,
    );
    for (const name of order)
      wiki.decide(wiki.preview(suggest(wiki, add("# " + name)).plan).token);
    assert.equal(
      wiki.current().state.nodes.filter((item) => !item.parent).length,
      3,
    );
    assert.equal(search(wiki, "续发").nodes[0].node.id, leaf.id);
  }
});
