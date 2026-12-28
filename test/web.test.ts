import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { server } from "../src/server.ts";
import type { Model } from "../src/planner.ts";
import { chromium } from "playwright-core";
import type { AddressInfo } from "node:net";
async function fixture(
  context: import("node:test").TestContext,
  model?: Model,
) {
  const dir = mkdtempSync(join(tmpdir(), "vault-test-"));
  const app = server(dir, model);
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + (app.address() as AddressInfo).port;
  context.after(() => {
    app.close();
    rmSync(dir, { force: true, recursive: true });
  });
  return { origin, dir };
}
test(
  "three-step offline demo builds a shared concept and conflicting evidence",
  { skip: !process.env.WIKI_BROWSER },
  async (context) => {
    const { origin } = await fixture(context);
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(4000);
      await page.goto(origin);
      await page.locator("[data-action=demo]").click();
      for (const step of [0, 1, 2]) {
        await page
          .locator('[data-action=demoStep][data-key="' + step + '"]')
          .click();
        await page.locator("[data-action=apply]").click();
      }
      await page.getByText("三篇笔记已整理").waitFor();
      await page.locator("#tree").getByText("相机").click();
      await page
        .locator("article")
        .getByText("与旧证据冲突", { exact: false })
        .waitFor();
      await page.locator("#tree").getByText("间隔拍摄").click();
      await page
        .locator("article")
        .getByText("巡检终端 → 间隔拍摄", { exact: false })
        .waitFor();
    } finally {
      await browser.close();
    }
  },
);
test("only same-origin POST accepts notes, no external pages", async (context) => {
  const { origin } = await fixture(context);
  assert.equal(
    (
      await fetch(origin + "/api", {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          space: "demo",
          action: "grow",
          value: ["s-invalid"],
        }),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetch(origin + "/api", {
        method: "POST",
        headers: {
          origin: "https://example.org",
          "Content-Type": "application/json",
        },
        body: "{}",
      })
    ).status,
    400,
  );
  assert.equal((await fetch(origin + "/src/server.ts")).status, 400);
});
test(
  "folder sync keeps the first scan local and gates model proposals per session",
  { skip: !process.env.WIKI_BROWSER || process.env.WIKI_CODEX === "0" },
  async (context) => {
    const calls: unknown[] = [];
    const { origin } = await fixture(context, async (input) => {
      calls.push(input.task);
      return input.task === "discover"
        ? { terms: ["相机"] }
        : {
            reason: "同步",
            nodes: [
              {
                id: "n-camera",
                parent: null,
                title: "相机",
                kind: "topic",
                ref: "S1L1",
              },
            ],
          };
    });
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      page.on("dialog", (dialog) => dialog.accept(dialog.defaultValue()));
      await page.addInitScript(() => {
        let revision = 0;
        Object.assign(window, {
          showDirectoryPicker: async () => ({
            name: "虚构笔记",
            async *entries() {
              revision++;
              yield [
                "note.md",
                {
                  kind: "file",
                  getFile: async () =>
                    new File(["相机使用续传。" + revision], "note.md", {
                      lastModified: revision,
                    }),
                },
              ];
            },
          }),
        });
      });
      await page.clock.install();
      await page.goto(origin);
      await page.locator("[data-action=watch]").click();
      await page
        .locator("#syncStatus")
        .getByText("已生成本地提案", { exact: false })
        .waitFor();
      assert.deepEqual(calls, []);
      await page.locator("[data-action=automation]").click();
      await page.clock.fastForward(31000);
      await page
        .locator("#syncStatus")
        .getByText("已生成模型提案", { exact: false })
        .waitFor();
      await page.locator("[data-action=watch]").click();
      await page.clock.fastForward(31000);
      assert.deepEqual(calls, ["discover", "plan"]);
      assert.equal(await page.locator("#tree button").count(), 0);
    } finally {
      await browser.close();
    }
  },
);
test(
  "browser stages notes, keeps AI edits pending and saves a cited inference",
  { skip: !process.env.WIKI_BROWSER || process.env.WIKI_CODEX === "0" },
  async (context) => {
    const calls: unknown[] = [];
    const { origin } = await fixture(context, async (input) => {
      calls.push(input.task);
      if (input.task === "answer")
        return { answer: "相机使用断点续传 [E1]", refs: ["E1"] };
      if (input.task === "plan")
        return {
          reason: "测试",
          nodes: [
            {
              id: "n-camera",
              title: "相机",
              kind: "topic",
              parent: null,
              ref: "S1L1",
            },
          ],
          claims: [
            {
              node: "n-camera",
              kind: "fact",
              text: "相机使用断点续传",
              ref: "S1L1",
            },
          ],
        };
      return { terms: ["相机"] };
    });
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      page.on("dialog", (dialog) => dialog.accept());
      await page.goto(origin);
      const click = (action: string) =>
        page
          .locator('[data-action="' + action + '"]')
          .first()
          .click();
      await click("paste");
      await page.fill("#origin", "试验");
      await page.fill("#text", "相机使用断点续传。");
      await click("archive");
      await page.waitForSelector(".pickSource");
      assert.deepEqual(calls, []);
      await click("grow");
      await page.waitForSelector("[data-action=apply]");
      assert.equal(await page.locator("#tree button").count(), 0);
      await click("apply");
      await page.waitForSelector("#tree button");
      await page.fill("#search", "相机");
      await page.locator("#search").press("Enter");
      await click("answer");
      await page.locator("#modal .citation").waitFor();
      await click("remember");
      await click("apply");
      await page.locator("dialog").waitFor({ state: "hidden" });
      await page.locator("#tree button").first().click();
      await page.locator("article .claim").getByText("推断").waitFor();
      assert.deepEqual(calls, ["discover", "plan", "query", "answer"]);
    } finally {
      await browser.close();
    }
  },
);
test(
  "read-only Obsidian import, graph and decisions",
  { skip: !process.env.WIKI_BROWSER },
  async (context) => {
    const { dir, origin } = await fixture(context);
    const vault = join(dir, "示范库");
    mkdirSync(join(vault, "硬件"), { recursive: true });
    const file = join(vault, "硬件", "眼镜.md");
    writeFileSync(file, "支持 [[续传|断点续传]]");
    writeFileSync(join(vault, "续传.md"), "已恢复");
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(4000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("dialog", (dialog) => dialog.accept(dialog.defaultValue()));
      await page.goto(origin);
      const click = async (text: string) =>
        page.getByText(text, { exact: false }).first().click();
      await page.waitForSelector("#files", { state: "attached" });
      await page.locator("#files").setInputFiles(vault);
      await click("确认应用");
      await page.waitForSelector("#tree button");
      await click("关联图谱");
      assert.equal(await page.locator(".graph .semantic").count(), 1);
      await page.locator("#search").fill("恢复");
      await page.locator("#search").press("Enter");
      await page.getByText("原文摘录").waitFor();
      await click("记录实践");
      await page.locator("#kind").selectOption("decision");
      await page.fill("#title", "同步方式");
      await page.fill("#body", "现场无网");
      await page.fill("#choice", "离线缓存");
      await page.fill("#option", "远端");
      await click("预览记录");
      await click("确认应用");
      await page.locator("#tree").getByText("同步方式").click();
      await page.getByText("未选理由 未知", { exact: false }).waitFor();
      assert.equal(readFileSync(file, "utf8"), "支持 [[续传|断点续传]]");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
