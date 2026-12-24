import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Wiki } from "../src/store.ts";
import { vaultPlan } from "../src/vault.ts";
import { show } from "../src/views.ts";
test("repeat imports, versioned citations, merge redirect and split by evidence", (context) => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-test-"));
  const wiki = new Wiki(dir, true);
  context.after(() => {
    wiki.db.close();
    rmSync(dir, { recursive: true });
  });
  const notes = [
    { path: "技术/恢复.md", body: "支持恢复" },
    { path: "重启.md", body: "重启后恢复" },
  ];
  const { plan } = vaultPlan(wiki, notes);
  wiki.decide(wiki.preview(plan).token);
  assert.equal(vaultPlan(wiki, notes).plan.claims.length, 0);
  notes[0].body = "不支持恢复";
  const update = vaultPlan(wiki, notes).plan;
  assert.equal(update.claims.length, 1);
  assert.equal(wiki.source(update.claims[0].evidence.source).version, 2);
  wiki.decide(wiki.preview(update).token);
  const [, target, old] = plan.nodes;
  const draft = { workspace: wiki.workspace, reason: "整理" };
  wiki.decide(
    wiki.preview({
      ...draft,
      base: 2,
      merges: [{ from: old.id, to: target.id }],
    }).token,
  );
  assert.equal(show(wiki.current().state, old.id).claims.length, 3);
  wiki.decide(
    wiki.preview({
      ...draft,
      base: 3,
      nodes: [{ ...old, id: "n-other", title: "分支" }],
      splits: [{ from: target.id, to: "n-other", claims: [1] }],
    }).token,
  );
  assert.equal(
    show(wiki.current().state, "n-other").claims[0].text,
    "重启后恢复",
  );
});
