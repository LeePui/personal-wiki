import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  check,
  hash,
  norm,
  pathOf,
  replaced,
  trail,
  type State,
  type Evidence,
} from "./model.ts";
import type { Wiki } from "./store.ts";

export function suggest(wiki: Wiki, source: string) {
  const { workspace, base, state } = wiki.current();
  const lines = wiki.source(source).body.split(/\r?\n/);
  const stack: { depth: number; id: string }[] = [];
  const nodes: State["nodes"] = [];
  const claims: State["claims"] = [];
  const moves = [];
  const warnings: string[] = [];
  let fenced = false;
  for (const [index, line] of lines.entries()) {
    if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced || !line.trim()) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    const evidence = { source, line: index + 1, quote: line.trim() };
    if (!heading) {
      const node = stack.at(-1)?.id;
      if (
        node &&
        !state.claims.some(
          (item) =>
            item.node === node &&
            item.evidence.source === source &&
            item.evidence.line === index + 1,
        )
      )
        claims.push({ node, text: line.trim(), kind: "excerpt", evidence });
      continue;
    }
    const depth = heading[1].length;
    const title = heading[2];
    while (stack.length && stack.at(-1)!.depth >= depth) stack.pop();
    const parent = stack.at(-1)?.id ?? null;
    const old = [...state.nodes, ...nodes].find((item) =>
      [item.title, ...item.aliases].some((name) => norm(name) === norm(title)),
    );
    const id = old?.id ?? "n-" + hash(norm(title)).slice(0, 24);
    if (!old)
      nodes.push({
        id,
        parent,
        title,
        aliases: [],
        kind: "topic",
        provisional: true,
        locked: false,
        evidence,
      });
    else {
      warnings.push("请核对同名含义 " + title);
      if (parent && old.parent !== parent && state.nodes.includes(old))
        moves.push({ id, from: old.parent, to: parent, evidence });
    }
    stack.push({ depth, id });
  }
  for (const node of nodes)
    if (
      nodes.some((child) => child.parent === node.id) ||
      moves.some((move) => move.to === node.id)
    )
      node.kind = "category";
  return {
    warnings,
    plan: {
      workspace,
      base,
      reason: "根据 Markdown 标题层级建议归类，正文为原文摘录",
      nodes,
      moves,
      claims,
    },
  };
}

export function show(state: State, id: string) {
  id = state.redirects?.[id] ?? id;
  const node = state.nodes.find((item) => item.id === id);
  check(node, "节点不存在");
  return {
    node,
    path: pathOf(state, id),
    children: state.nodes
      .filter((item) => item.parent === id)
      .map((item) => item.id),
    claims: state.claims.filter((item) => item.node === id),
    links: state.links.filter((item) => [item.from, item.to].includes(id)),
  };
}
export function search(wiki: Wiki, query: string) {
  const { state } = wiki.current();
  const term = norm(query);
  check(term, "请输入关键词");
  const matches = (value: string) => norm(value).includes(term);
  const nodes = state.nodes
    .map((node) => {
      const detail = show(state, node.id);
      const rank = [
        matches(node.title),
        node.aliases.some(matches),
        matches(JSON.stringify(node.decision ?? {})),
        detail.claims.some((item) => matches(item.text)),
        detail.links.some((link) => matches(link.reason)),
      ].indexOf(true);
      return { rank, ...detail };
    })
    .filter((item) => item.rank >= 0)
    .sort((left, right) => left.rank - right.rank);
  const hits = wiki.sources().flatMap((source) =>
    source.body.split(/\r?\n/).flatMap((quote, index) =>
      matches(quote)
        ? [
            {
              source: source.id,
              version: source.version,
              line: index + 1,
              quote,
            },
          ]
        : [],
    ),
  );
  return { nodes, hits };
}
export function review(wiki: Wiki) {
  const { state } = wiki.current();
  const used = new Set(
    [...state.nodes, ...state.claims, ...state.links].map(
      (item) => item.evidence.source,
    ),
  );
  return {
    inbox: wiki
      .sources()
      .filter((item) => !used.has(item.id))
      .map((item) => item.id),
    provisional: state.nodes
      .filter((item) => item.provisional)
      .map((item) => item.id),
    unverified: state.nodes
      .filter(
        (item) =>
          item.decision &&
          !state.links.some(
            (link) => link.to === item.id && link.type === "validates",
          ),
      )
      .map((item) => item.id),
    attention: state.claims.filter(
      (item) =>
        (["conflict", "pending"].includes(item.kind) ||
          item.facet === "待验证") &&
        !replaced(state, item),
    ),
    reviews: wiki.db
      .prepare("SELECT token,status,note,plan FROM reviews")
      .all(),
  };
}
const safe = (text: string) =>
  text
    .replace(
      /[&<>\[\]!*_~\x60\\|#]/g,
      (char) => "&#" + char.charCodeAt(0) + ";",
    )
    .replaceAll("\n", " ");
export function markdownPages(wiki: Wiki) {
  const { state, base } = wiki.current();
  const ref = (id: string) =>
    "[[" +
    id +
    "|" +
    safe(state.nodes.find((item) => item.id === id)!.title) +
    "]]";
  const cite = (ev: Evidence) =>
    "[[" + ev.source + "|原文 L" + ev.line + "]] 「" + safe(ev.quote) + "」";
  const pages = new Map<string, string>();
  for (const [old, target] of Object.entries(state.redirects ?? {}))
    pages.set(old, "已合并至 " + ref(target));
  const directory = state.nodes
    .map((node) =>
      trail(state, node.id)
        .map((item) => ref(item.id))
        .join(" → "),
    )
    .sort();
  const events = state.nodes
    .filter((node) => node.date)
    .map((node) => node.date + " " + ref(node.id))
    .sort();
  const changes = wiki
    .history()
    .map((row) =>
      [
        row.rev,
        row.created,
        safe(
          row.event.plan?.reason ??
            (row.rev ? "恢复至 " + row.event.restore : "初始化"),
        ),
        ...(row.event.paths ?? []).map(
          (path: { from: string | null; to: string }) =>
            safe((path.from ?? "新增") + " → " + path.to),
        ),
      ].join(" · "),
    );
  const sources = wiki.sources().map((source) => {
    pages.set(
      source.id,
      [
        "# 来源",
        ...wiki
          .locations(source.id)
          .map((row) => safe(String(row.origin)) + " v" + row.version),
        source.created,
        ...source.body
          .split(/\r?\n/)
          .map((line, index) => "    L" + (index + 1) + " " + line),
      ].join("\n\n"),
    );
    return (
      "[[" +
      source.id +
      "|" +
      safe(source.origin) +
      " v" +
      source.version +
      "]]"
    );
  });
  pages.set(
    "首页",
    [
      "# Personal Wiki · v" + base,
      ...directory,
      "## 事件",
      ...events,
      "## 变更",
      ...changes,
      "## 来源",
      ...sources,
    ].join("\n\n"),
  );
  for (const node of state.nodes) {
    const detail = show(state, node.id);
    const decision = node.decision;
    const lines = [
      "# " + safe(node.title),
      "[[首页]] · " + node.kind + (node.provisional ? " · 暂定" : ""),
      trail(state, node.id)
        .slice(0, -1)
        .map((item) => ref(item.id))
        .join(" → "),
      safe(node.aliases.join(" / ")),
      node.date ?? "",
      cite(node.evidence),
    ];
    if (decision)
      lines.push(
        "## 当时的决策",
        "约束 " + safe(decision.constraints),
        "选择 " + safe(decision.choice),
        ...decision.alternatives.map(
          (item) =>
            "备选 " +
            safe(item.option) +
            " · 未选理由 " +
            safe(item.reason ?? "未知"),
        ),
        "预期 " + safe(decision.expected ?? "未知"),
        "验证方式 " + safe(decision.verify ?? "未知"),
      );
    lines.push(
      ...detail.children.map(ref),
      ...detail.claims.map((item) =>
        [
          item.date,
          item.facet,
          replaced(state, item) ? "已被替代" : item.kind,
          safe(item.text),
          safe(item.scope ?? ""),
          cite(item.evidence),
          ...(item.support?.map(cite) ?? []),
          item.compares ? item.revision + " " + cite(item.compares) : "",
        ].join(" "),
      ),
      ...detail.links.map((link) =>
        [
          ref(link.from),
          link.type,
          ref(link.to),
          safe(link.reason),
          cite(link.evidence),
        ].join(" "),
      ),
    );
    pages.set(node.id, lines.filter(Boolean).join("\n\n"));
  }
  return { pages, base };
}
export function exportVault(wiki: Wiki, dest: string) {
  const { pages, base } = markdownPages(wiki);
  mkdirSync(dest, { mode: 0o700 });
  for (const [name, body] of pages)
    writeFileSync(join(dest, name + ".md"), body + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  return { pages: pages.size, base };
}
