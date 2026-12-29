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
import { unzipSync, strFromU8 } from "fflate";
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
  "studio can resume and reject a change without losing raw text",
  { skip: !process.env.WIKI_BROWSER },
  async (context) => {
    const { origin } = await fixture(context);
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    context.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    page.on("dialog", (dialog) => dialog.accept("不确定分类"));
    const click = (act: string) =>
      page
        .locator('[data-act="' + act + '"]')
        .first()
        .click();
    await page.goto(origin);
    await page.locator("[data-action=studio]").first().click();
    await click("add");
    await page.fill("#origin", "试验.md");
    await page.fill("#body", "新系统包含缓存模块。\n<script>测试</script>");
    await click("capture");
    await click("local");
    await click("cancel");
    await page.getByText("知识脉络", { exact: true }).click();
    await click("review");
    await click("resume");
    await click("reject");
    await page.locator("dialog").waitFor({ state: "hidden" });
    await page.getByText("共读新文章 →").click();
    await page.locator(".reading").getByText("<script>测试</script>").waitFor();
    assert.equal(await page.locator(".reading script").count(), 0);
    assert.equal(await page.locator("#jump").count(), 0);
  },
);
test(
  "studio demo keeps real libraries isolated, shows changes and allows replay",
  { skip: !process.env.WIKI_BROWSER },
  async (context) => {
    const calls: unknown[] = [];
    const { origin } = await fixture(context, async (input) => {
      calls.push(input);
      throw Error("unexpected");
    });
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    context.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    page.on("dialog", (dialog) => dialog.accept());
    const click = (act: string) =>
      page
        .locator('[data-act="' + act + '"]')
        .first()
        .click();
    await page.goto(origin + "/studio.html");
    await page
      .locator(".concept h2")
      .getByText("Eval", { exact: false })
      .waitFor();
    await page.locator(".diagram [data-key=n-gate]").click();
    await page
      .getByText("尚未验证评分稳定性", { exact: false })
      .first()
      .waitFor();
    await page.locator(".diagram [data-key=n-eval]").click();
    await page.getByText("共读新文章 →").click();
    await click("example");
    await page.locator(".reply .cite").first().click();
    await page.locator("dialog .chosen").waitFor();
    await page.keyboard.press("Escape");
    await click("grow");
    await click("cancel");
    await page.getByText("知识脉络", { exact: true }).click();
    assert.equal(await page.locator(".diagram [data-key=n-swap]").count(), 0);
    await page.getByText("共读新文章 →").click();
    await click("grow");
    await click("apply");
    await page.locator(".diagram [data-key=n-swap]").waitFor();
    await page.locator(".concept .new").first().waitFor();
    await click("history");
    await page
      .locator(".history")
      .getByText("局限", { exact: false })
      .first()
      .waitFor();
    await page.getByText("回到知识脉络").click();
    await click("reset");
    await page.getByText("共读新文章 →").waitFor();
    await page.selectOption("#library", "个人知识库");
    await page.locator(".empty").waitFor();
    assert.equal(await page.locator(".diagram").count(), 0);
    assert.deepEqual(calls, []);
  },
);
test(
  "personal library grows locally, follows up on evidence, saves insights, exports and restores",
  { skip: !process.env.WIKI_BROWSER || process.env.WIKI_CODEX === "0" },
  async (context) => {
    const calls: Record<string, unknown>[] = [];
    const { origin } = await fixture(context, async (input) => {
      calls.push(input);
      if (input.task === "synthesize")
        return { text: "多次评判需要核对一致性。", refs: ["E1"] };
      return { answer: "需要继续验证 [L2]", refs: ["L2", "E1"] };
    });
    const browser = await chromium.launch({
      executablePath: process.env.WIKI_BROWSER,
    });
    context.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4500);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    const click = (act: string) =>
      page
        .locator('[data-act="' + act + '"]')
        .first()
        .click();
    await page.goto(origin);
    await page.locator("[data-action=studio]").first().click();
    await click("add");
    await page.fill("#origin", "架构.md");
    await page.fill(
      "#body",
      "Agent = LLM + Harness\nHarness 包含 Prompt、Tool、Skill、Eval。\nEval 包含 模型评判。",
    );
    await click("capture");
    await click("local");
    await click("apply");
    await page.locator(".diagram g[aria-label=Eval]").click();
    await page.getByText("共读新文章 →").click();
    await page.fill("#query", "这篇补了什么？");
    await click("ask");
    await page.locator(".reply").waitFor();
    await page.fill("#query", "还缺什么？");
    await click("ask");
    await page.locator(".reply").nth(1).waitFor();
    assert.equal((calls[1].history as unknown[]).length, 1);
    await click("keep");
    await click("apply");
    await page
      .locator(".concept")
      .getByText("需要继续验证", { exact: false })
      .waitFor();
    await page.getByText("共读新文章 →").click();
    await page.locator('.reading [data-key="2"]').click();
    await page.fill("#thought", "我要用客服工单做验证。");
    await click("thought");
    await click("apply");
    await page.locator(".concept").getByText("个人理解").first().waitFor();
    await click("synthesize");
    await click("apply");
    await page.locator(".concept .insight").waitFor();
    const download = page.waitForEvent("download");
    await click("export");
    const files = unzipSync(readFileSync(await (await download).path()));
    const content = Object.values(files)
      .map((item) => strFromU8(item))
      .join("\n");
    assert.match(content, /我要用客服工单做验证/);
    assert.match(content, /多次评判需要核对一致性/);
    assert.doesNotMatch(content, /双评实验/);
    await click("history");
    await page
      .locator(".history > details")
      .nth(1)
      .locator("summary")
      .first()
      .click();
    await page
      .locator(".history > details")
      .nth(1)
      .locator("[data-act=restore]")
      .click();
    await page.locator(".diagram").waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(
      calls.map((input) => input.task),
      ["reading", "reading", "synthesize"],
    );
  },
);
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
      await page.fill("#more", "蓝牙 | 需要配对\n有线");
      await page.selectOption("#technology", { label: "续传" });
      await page.fill("#technicalReason", "网络恢复后继续发送");
      await click("预览记录");
      await click("确认应用");
      await page.locator("#tree").getByText("同步方式").click();
      await page.getByText("远端 · 未选理由 未知", { exact: true }).waitFor();
      await page.getByText("有线 · 未选理由 未知", { exact: true }).waitFor();
      await page
        .getByText("蓝牙 · 未选理由 需要配对", { exact: false })
        .waitFor();
      await page
        .getByText("网络恢复后继续发送", { exact: false })
        .first()
        .waitFor();
      await page.locator("[data-action=follow]").click();
      await page.fill("#title", "现场复测");
      await page.fill("#body", "仅验证网络恢复后可以发送");
      await click("预览记录");
      await click("确认应用");
      await page.locator("#tree").getByText("同步方式").click();
      await page
        .getByText("验证 · 仅验证网络恢复后可以发送", { exact: false })
        .first()
        .waitFor();
      assert.equal(readFileSync(file, "utf8"), "支持 [[续传|断点续传]]");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
