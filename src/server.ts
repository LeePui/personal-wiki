import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { Wiki } from "./store.ts";
import { hash, check } from "./model.ts";
import { ask } from "./agent.ts";
import { inspect, rank, intelligence } from "./engine.ts";
import { review, suggest } from "./views.ts";
import { vaultPlan } from "./vault.ts";

export function server(root: string) {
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
      if (
        req.method === "GET" &&
        ["/", "/app.js", "/style.css"].includes(url)
      ) {
        res.setHeader(
          "Content-Type",
          (url === "/"
            ? "text/html"
            : url === "/app.js"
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
      wiki = new Wiki(dir, !existsSync(join(dir, "wiki.sqlite")));
      const { state, base, workspace } = wiki.current();
      switch (action) {
        case "load": {
          const report = review(wiki);
          send({
            state,
            workspace,
            base,
            history: wiki.history(),
            sources: wiki.sources(),
            ai: process.env.WIKI_CODEX === "1",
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
        case "import": {
          const notes = z
            .array(z.strictObject({ path: z.string(), body: z.string() }))
            .min(1)
            .parse(value);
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
        case "ask":
          send({ ...ask(wiki, value), ranked: rank(state, value) });
          break;
        case "inspect":
          send(inspect(state));
          break;
        case "answer":
        case "extract":
        case "organize":
          send(await intelligence(wiki, action, value));
          break;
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
