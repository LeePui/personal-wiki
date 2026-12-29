import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { Wiki } from "./store.ts";
import { hash, check } from "./model.ts";
import { ask } from "./agent.ts";
import { inspect, rank } from "./engine.ts";
import { localPlan } from "./local.ts";
import { answer, planSources, provider, type Model } from "./planner.ts";
import { review, suggest, markdownPages } from "./views.ts";
import { zipSync, strToU8 } from "fflate";
import { vaultPlan, collect, queue } from "./vault.ts";
import { discuss, synthesize } from "./reading.ts";
import { growNewBranch } from "./automation.ts";

export function server(root: string, model: Model = provider()) {
  const active = new Map<string, string>();
  return createServer(async (req, res) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const host = "127.0.0.1:" + req.socket.localPort;
    const send = (value: unknown) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    let wiki: Wiki | undefined;
    try {
      check(req.headers.host === host, "仅限本机");
      const url = req.url!;
      if (req.method === "GET" && url === "/favicon.ico") {
        res.writeHead(204).end();
        return;
      }
      if (
        req.method === "GET" &&
        [
          "/",
          "/app.js",
          "/style.css",
          "/studio.html",
          "/studio.js",
          "/studio.css",
          "/sample.js",
          "/network.js",
          "/network.css",
        ].includes(url)
      ) {
        res.setHeader(
          "Content-Type",
          (url === "/" || url.endsWith(".html")
            ? "text/html"
            : url.endsWith(".js")
              ? "text/javascript"
              : "text/css") + "; charset=utf-8",
        );
        res.end(
          readFileSync(
            new URL(
              "./web" + (url === "/" ? "/index.html" : url),
              import.meta.url,
            ),
          ),
        );
        return;
      }
      check(
        req.method === "POST" &&
          url === "/api" &&
          req.headers.origin === "http://" + host &&
          req.headers["content-type"] === "application/json",
        "拒绝请求",
      );
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        check(size <= 32000000, "请分批导入，每批不超过 32 MB");
        chunks.push(chunk);
      }
      const { space, action, value } = JSON.parse(
        Buffer.concat(chunks).toString(),
      );
      const dir = join(
        root,
        hash(z.string().trim().min(1).max(200).parse(space)),
      );
      if (action === "progress") {
        send({ stage: active.get(dir) ?? "" });
        return;
      }
      wiki = new Wiki(dir, !existsSync(join(dir, "wiki.sqlite")));
      const { state, base, workspace } = wiki.current();
      switch (action) {
        case "export": {
          const { pages } = markdownPages(wiki);
          const files = Object.fromEntries(
            [...pages].map(([name, body]) => [
              name + ".md",
              strToU8(body + "\n"),
            ]),
          );
          res.setHeader("Content-Type", "application/zip");
          res.setHeader(
            "Content-Disposition",
            "attachment; filename=personal-wiki-v" + base + ".zip",
          );
          res.end(zipSync(files));
          break;
        }
        case "load": {
          const report = review(wiki);
          send({
            state,
            workspace,
            base,
            history: wiki.history(),
            sources: wiki.sources(),
            ai: process.env.WIKI_OLLAMA
              ? "Ollama"
              : process.env.WIKI_CODEX !== "0"
                ? "Codex"
                : null,
            queue: queue(wiki),
            ...report,
            reviews: report.reviews
              .filter((item) => item.status === "pending")
              .map((item) => ({
                ...item,
                plan: JSON.parse(String(item.plan)),
              })),
          });
          break;
        }
        case "collect":
        case "import": {
          const notes = z
            .array(z.strictObject({ path: z.string(), body: z.string() }))
            .min(1)
            .parse(value);
          if (action === "collect") {
            send(collect(wiki, notes));
            break;
          }
          const { plan, warnings } = vaultPlan(wiki, notes);
          send(
            plan.nodes.length + plan.claims.length + plan.links.length
              ? { ...wiki.preview(plan), warnings }
              : { message: "已同步，没有新增内容" },
          );
          break;
        }
        case "note":
          send(
            wiki.capture(
              z.string().parse(value.body),
              z.string().parse(value.title),
            ),
          );
          break;
        case "capture": {
          const source = wiki.capture(
            z.string().parse(value.body),
            z.string().parse(value.title),
          );
          const { plan } = suggest(wiki, source.id);
          send(
            plan.nodes.length + plan.claims.length + plan.moves.length
              ? wiki.preview(plan)
              : { message: "已归档至原文库" },
          );
          break;
        }
        case "related": {
          const article = wiki.source(z.string().parse(value));
          send(rank(state, article.body.slice(0, 12000)));
          break;
        }
        case "ask":
          send({ ...ask(wiki, value), ranked: rank(state, value) });
          break;
        case "inspect":
          send(inspect(state));
          break;
        case "autoLocal":
          send(
            await growNewBranch(
              wiki,
              z.array(z.string()).min(1).max(6).parse(value),
            ),
          );
          break;
        case "local":
          send(localPlan(wiki, z.array(z.string()).min(1).max(6).parse(value)));
          break;
        case "synthesize":
        case "discuss":
        case "autoGrow":
        case "grow":
        case "answer":
        case "extract":
        case "organize": {
          check(
            (process.env.WIKI_OLLAMA || process.env.WIKI_CODEX !== "0") &&
              req.headers["x-wiki-ai"] === "confirmed",
            "需要确认模型处理",
          );
          check(!active.has(dir), "当前库已有任务在运行");
          const run: Model = async (input) => {
            const stages: Record<string, string> = {
              discover: "从原文提取概念与别名",
              plan: input.retry
                ? "修正未通过校验的提案"
                : "对齐已有概念、比较证据和组织目录",
              query: "分析问题和检索词",
              reading: "对照文章与已有知识",
              synthesize: "综合概念、适用条件与证据",
              answer: "核对原文并整理回答",
            };
            active.set(dir, stages[String(input.task)]);
            return model(input);
          };
          active.set(dir, "准备资料");
          try {
            if (action === "autoGrow")
              send(
                await growNewBranch(
                  wiki,
                  z.array(z.string()).min(1).max(6).parse(value),
                  run,
                ),
              );
            else if (action === "synthesize")
              send(await synthesize(wiki, z.string().parse(value), run));
            else if (action === "discuss")
              send(await discuss(wiki, value, run));
            else if (action === "answer")
              send(
                await answer(wiki, z.string().trim().min(1).parse(value), run),
              );
            else {
              const ids =
                action === "grow"
                  ? z.array(z.string()).min(1).max(6).parse(value)
                  : action === "extract"
                    ? [z.string().parse(value)]
                    : [];
              const focus =
                action === "organize" && value
                  ? z.string().parse(value)
                  : undefined;
              if (focus)
                check(
                  state.nodes.some((node) => node.id === focus),
                  "节点不存在",
                );
              send(await planSources(wiki, ids, run, focus));
            }
          } finally {
            active.delete(dir);
          }
          break;
        }
        case "preview":
          send(wiki.preview(value));
          break;
        case "apply":
          send(wiki.decide(z.string().parse(value)));
          break;
        case "reject":
          send(
            wiki.decide(
              z.string().parse(value.token),
              z.string().trim().min(1).parse(value.reason),
            ),
          );
          break;
        case "restore":
          send(
            wiki.restore(z.int().parse(value.rev), z.int().parse(value.base)),
          );
          break;
        default:
          throw Error("未知操作");
      }
    } catch (error) {
      res.statusCode = 400;
      send({ error: (error as Error).message });
    } finally {
      wiki?.db.close();
    }
  });
}
