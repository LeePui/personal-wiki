import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wiki } from "../src/store.ts";
import { planSources, answer } from "../src/planner.ts";
import { pathOf } from "../src/model.ts";
test(
  "live Codex: grow from two plain notes and answer with citations",
  { skip: process.env.WIKI_LIVE !== "1" },
  async (context) => {
    const dir = mkdtempSync(join(tmpdir(), "wiki-bench-"));
    const wiki = new Wiki(dir, true);
    context.after(() => {
      wiki.db.close();
      rmSync(dir, { recursive: true });
    });
    const first = wiki.capture(
      "温室网关使用断点续传。网络恢复后从上次确认的分片继续发送。没有测试重复分片。",
      "A.md",
    );
    const draft = await planSources(wiki, [first.id]);
    assert.ok("plan" in draft);
    console.log(draft.paths);
    wiki.decide(draft.token);
    const identity = wiki
      .current()
      .state.nodes.find((node) => node.title.includes("断点续传"));
    assert.ok(identity);
    const second = wiki.capture(
      "架构评审明确了温室网关的模块划分。温室网关下设数据同步模块，断点续传与分片校验都归入数据同步模块。\n回归测试发现断点续传会重复写入，仍需验证去重策略。",
      "B.md",
    );
    const update = await planSources(wiki, [second.id]);
    assert.ok("plan" in update);
    console.log(update.paths);
    wiki.decide(update.token);
    const path = pathOf(wiki.current().state, identity.id);
    assert.match(path, /数据同步.*断点续传/);
    const response = await answer(wiki, "断点续传能保证不会重复写入吗？");
    console.log(response.answer);
    assert.ok(response.citations.some((item) => item.source === second.id));
  },
);
