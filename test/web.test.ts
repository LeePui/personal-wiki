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
import { chromium } from "playwright-core";
import type { AddressInfo } from "node:net";
async function fixture(context: import("node:test").TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "vault-test-"));
  const app = server(dir);
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + (app.address() as AddressInfo).port;
  context.after(() => {
    app.close();
    rmSync(dir, { force: true, recursive: true });
  });
  return { origin, dir };
}
test("only same-origin POST accepts notes, no external pages", async (context) => {
  const { origin } = await fixture(context);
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
