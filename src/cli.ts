import { readFileSync } from "node:fs";
import { z } from "zod";
import { Wiki } from "./store.ts";
import { planSchema, check } from "./model.ts";
import { search, show, exportVault, suggest, review } from "./views.ts";
import { ask, brief } from "./agent.ts";
import { execFileSync } from "node:child_process";
import { planSources, answer, provider } from "./planner.ts";
import { discuss, synthesize } from "./reading.ts";
import { localPlan } from "./local.ts";

process.umask(0o077);
const [dir, command, arg, extra, ...rest] = process.argv.slice(2);
const usage =
  "node src/cli.ts <workspace> init | ingest FILE [ORIGIN] | suggest SOURCE | local SOURCE | search QUERY | ask QUESTION | brief SOURCE | grow SOURCE | answer QUESTION | read SOURCE QUESTION | synthesize ID | propose SOURCE PROGRAM [ARG...] | show ID | context | schema | preview FILE | apply TOKEN | reject TOKEN REASON | history | restore REV BASE | review | export NEW_DIR";
function run(wiki: Wiki) {
  check(
    command === "propose" ||
      (!rest.length &&
        (!extra || ["ingest", "reject", "restore", "read"].includes(command))),
    usage,
  );
  if (!["init", "context", "schema", "review", "history"].includes(command))
    check(arg, usage);
  switch (command) {
    case "local":
      return localPlan(wiki, [arg]);
    case "read":
    case "synthesize":
    case "grow":
    case "answer":
      check(
        process.env.WIKI_OLLAMA || process.env.WIKI_CODEX !== "0",
        "禁用了模型",
      );
      if (command === "read") {
        check(extra, usage);
        return discuss(
          wiki,
          { source: arg, question: extra, history: [] },
          provider(),
        );
      }
      if (command === "synthesize") return synthesize(wiki, arg, provider());
      return command === "grow" ? planSources(wiki, [arg]) : answer(wiki, arg);
    case "init":
    case "context":
      return wiki.current();
    case "ingest":
      return wiki.ingest(arg, extra);
    case "suggest": {
      const { warnings, plan } = suggest(wiki, arg);
      if (!plan.nodes.length && !plan.moves.length && !plan.claims.length)
        return {
          warnings,
          message: "没有新的标题或摘录，原文可检索，需要时可使用 Agent 整理",
        };
      return { warnings, ...wiki.preview(plan) };
    }
    case "schema":
      return z.toJSONSchema(planSchema, { io: "input" });
    case "preview":
      return wiki.preview(JSON.parse(readFileSync(arg, "utf8")));
    case "review":
      return review(wiki);
    case "apply":
      return wiki.decide(arg);
    case "reject":
      check(extra, usage);
      return wiki.decide(arg, extra);
    case "restore":
      check(/^\d+$/.test(arg) && /^\d+$/.test(extra), usage);
      return wiki.restore(Number(arg), Number(extra));
    case "history":
      return wiki.history();
    case "search":
      return search(wiki, arg);
    case "ask":
      return ask(wiki, arg);
    case "brief":
      return brief(wiki, arg);
    case "propose": {
      check(extra, usage);
      const input = JSON.stringify(brief(wiki, arg));
      let output: string;
      try {
        output = execFileSync(extra, rest, {
          input,
          encoding: "utf8",
          timeout: 180000,
          maxBuffer: 8 * 1024 * 1024,
        });
      } catch {
        throw Error("Agent 运行失败或超时，请检查程序及授权。原文仍在库中。");
      }
      return wiki.preview(JSON.parse(output));
    }
    case "show":
      return arg.startsWith("s-")
        ? { ...wiki.source(arg), locations: wiki.locations(arg) }
        : show(wiki.current().state, arg);
    case "export":
      return wiki.transaction(() => exportVault(wiki, arg));
    default:
      throw Error(usage);
  }
}
try {
  if (!command) console.log(usage);
  else {
    const wiki = new Wiki(dir, command === "init");
    try {
      console.log(JSON.stringify(await run(wiki), null, 2));
    } finally {
      wiki.db.close();
    }
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
