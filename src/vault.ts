import { check, hash, norm, type Entry, type State } from "./model.ts";
import type { Wiki } from "./store.ts";
export type Note = { path: string; body: string };
export function collect(wiki: Wiki, notes: Note[]) {
  const sources = [];
  for (const note of notes) {
    check(
      /\.md$/i.test(note.path) &&
        !note.path.split("/").some((part) => !part || part.startsWith(".")),
      "仅接受库内 Markdown",
    );
    sources.push(wiki.capture(note.body, note.path));
  }
  return {
    added: sources.filter((item) => !item.duplicate).length,
    ids: [...new Set(sources.map((item) => item.id))],
  };
}
export function queue(wiki: Wiki) {
  const { state } = wiki.current();
  const processed = new Set(state.processed ?? []);
  const latest = wiki.db
    .prepare(
      "SELECT source FROM locations AS current WHERE version=(SELECT max(version) FROM locations WHERE origin=current.origin) ORDER BY rowid",
    )
    .all();
  return [...new Set(latest.map((row) => String(row.source)))].filter(
    (id) => !processed.has(id),
  );
}
export function vaultPlan(wiki: Wiki, notes: Note[]) {
  const { workspace, base, state } = wiki.current();
  const nodes: Entry[] = [],
    claims: State["claims"] = [],
    links: State["links"] = [];
  const warnings: string[] = [];
  const known = new Map(state.nodes.map((node) => [node.id, node]));
  const labels = new Set(
    state.nodes.flatMap((item) => [item.title, ...item.aliases]).map(norm),
  );
  const files = new Map<string, string>();
  const byName = new Map<string, string[]>();
  const key = (path: string) => "n-" + hash(path).slice(0, 24);
  for (const { path, body } of notes) {
    check(
      /\.md$/i.test(path) &&
        !path.split("/").some((part) => !part || part.startsWith(".")) &&
        body.trim() &&
        !body.includes("\0"),
      "笔记无效",
    );
    const target = path.slice(0, -3);
    const name = norm(target.split("/").at(-1)!);
    files.set(norm(target), key(path));
    byName.set(name, [...(byName.get(name) ?? []), key(path)]);
  }
  for (const { path, body } of notes) {
    const { id: source } = wiki.capture(body, path);
    const lines = body.split(/\r?\n/);
    const first = lines.findIndex((line) => line.trim());
    const evidence = { source, line: first + 1, quote: lines[first].trim() };
    const parts = path.split("/");
    let parent: string | null = null;
    for (const [index, name] of parts.entries()) {
      const leaf = index === parts.length - 1;
      const full = parts.slice(0, index + 1).join("/");
      const id = key(leaf ? path : full + "/");
      if (!known.has(id) && !state.redirects?.[id]) {
        const raw =
          (leaf ? name.slice(0, -3) : name)
            .replace(/[\[\]|#^<>\r\n]/g, " ")
            .trim()
            .slice(0, 110) || "笔记";
        const title = labels.has(norm(raw)) ? raw + " · " + id.slice(-10) : raw;
        const node: Entry = {
          title,
          id,
          parent,
          kind: leaf ? "topic" : "category",
          aliases: [],
          provisional: true,
          locked: false,
          evidence,
        };
        labels.add(norm(title));
        nodes.push(node);
        known.set(id, node);
      }
      parent = state.redirects?.[id] ?? id;
    }
    const node = parent!;
    let fence = false;
    const recorded = state.claims.some(
      (item) => item.node === node && item.evidence.source === source,
    );
    for (const [index, line] of lines.entries()) {
      if (/^\s*(?:~~~|```)/.test(line)) {
        fence = !fence;
        continue;
      }
      if (fence || !line.trim()) continue;
      const evidence = { source, line: index + 1, quote: line.trim() };
      if (!recorded)
        claims.push({ node, text: line.trim(), kind: "excerpt", evidence });
      for (const match of line.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
        const label = norm(match[1].replace(/\.md$/i, ""));
        const matches = byName.get(label) ?? [];
        const resolved = label.includes("/")
          ? files.get(label)
          : matches.length === 1
            ? matches[0]
            : undefined;
        if (!resolved) {
          warnings.push(path + " → " + match[1]);
          continue;
        }
        const to = state.redirects?.[resolved] ?? resolved;
        if (
          node !== to &&
          ![...links, ...state.links].some(
            (link) =>
              link.from === node && link.to === to && link.type === "related",
          )
        )
          links.push({
            from: node,
            to,
            type: "related",
            reason: "Obsidian 双链",
            evidence,
          });
      }
    }
  }
  return {
    warnings,
    plan: {
      workspace,
      base,
      nodes,
      claims,
      links,
      reason: "同步 Obsidian 目录、笔记及双链",
    },
  };
}
