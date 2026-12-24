import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

test("TXT agent adapter produces review only, multiple origins share one snapshot", (context) => {
  const dir = mkdtempSync(join(tmpdir(), "personal-wiki-"));
  context.after(() => rmSync(dir, { recursive: true }));
  const run = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ["src/cli.ts", dir, ...args], {
        encoding: "utf8",
      }),
    );
  run("init");
  const file = join(dir, "sample.txt");
  writeFileSync(file, "客厅墙面选用水性漆。");
  const { id } = run("ingest", file, "装修笔记");
  assert.equal(run("ingest", file, "材料清单").duplicate, true);
  assert.equal(run("show", id).locations.length, 2);
  const program =
    "const {workspace,base,source,lines}=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(JSON.stringify({workspace,base,reason:'装修记录',nodes:[{id:'n-paint',title:'水性漆',kind:'topic',parent:null,evidence:{source,...lines[0]}}]}))";
  const proposal = run("propose", id, process.execPath, "-e", program);
  assert.equal(run("context").base, 0);
  run("apply", proposal.token);
  assert.equal(run("ask", "水性漆").results[0].node.id, "n-paint");
  writeFileSync(file, "材料已更换");
  assert.equal(run("ingest", file, "材料清单").version, 2);
});
