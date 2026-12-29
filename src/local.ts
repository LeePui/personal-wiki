import {
  check,
  hash,
  norm,
  type Entry,
  type Evidence,
  type Plan,
} from "./model.ts";
import type { Wiki } from "./store.ts";

const label = (text: string) =>
  text
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, "$1")
    .replace(/[「」“”*]/g, "")
    .trim();
const valid = (name: string) =>
  /^[\p{L}\d][\p{L}\d _./+-]{0,23}$/u.test(name) &&
  !/(?:不|没|未|可能|如果|并非|计划|能否|是否|需要|建议|考虑|应该|可以|已经|正在|目前|已知|通过|我们|本次|进行|能够)/.test(
    name,
  );

export function localPlan(wiki: Wiki, sources: string[]) {
  const { state, workspace, base } = wiki.current();
  const nodes: Entry[] = [],
    claims: Plan["claims"] = [],
    moves: Plan["moves"] = [],
    links: Plan["links"] = [];
  const names = new Map<string, Entry>();
  for (const node of state.nodes)
    for (const name of [node.title, ...node.aliases])
      names.set(norm(name), node);
  const warnings = new Set<string>();
  const recorded = new Set(
    state.claims.map((item) =>
      [item.node, item.evidence.source, item.evidence.line].join(":"),
    ),
  );
  const batch = new Set<string>();
  function identify(
    name: string,
    evidence: Evidence,
    kind: Entry["kind"] = "topic",
  ) {
    const existing = names.get(norm(name));
    if (existing) return existing;
    const node: Entry = {
      id: "n-" + hash(norm(name)).slice(0, 24),
      parent: null,
      title: name,
      aliases: [],
      locked: false,
      provisional: true,
      kind,
      evidence,
    };
    names.set(norm(name), node);
    nodes.push(node);
    return node;
  }
  function place(
    child: Entry,
    parent: Entry,
    evidence: Evidence,
    explicit: boolean,
  ) {
    if (child.id === parent.id || child.parent === parent.id) return;
    if (child.locked || (!explicit && (!nodes.includes(child) || child.parent)))
      return;
    if (nodes.includes(child)) {
      if (child.parent && child.parent !== parent.id) {
        warnings.add(child.title + " 有多个候选父级，保留原路径并补充关系");
        return;
      }
      child.parent = parent.id;
      return;
    }
    const prior = moves.find((move) => move.id === child.id);
    if (prior) {
      if (prior.to !== parent.id)
        warnings.add(child.title + " 有多个候选父级，请核对");
      return;
    }
    moves.push({ id: child.id, from: child.parent, to: parent.id, evidence });
  }
  function relate(
    from: Entry,
    to: Entry,
    type: Plan["links"][number]["type"],
    evidence: Evidence,
  ) {
    if (
      from.id === to.id ||
      [...state.links, ...links].some(
        (link) =>
          link.from === from.id &&
          link.to === to.id &&
          link.type === type &&
          link.evidence.source === evidence.source,
      )
    )
      return;
    links.push({
      from: from.id,
      to: to.id,
      type,
      evidence,
      reason: evidence.quote,
    });
  }
  function record(
    node: Entry,
    evidence: Evidence,
    facet?: Plan["claims"][number]["facet"],
  ) {
    const key = [node.id, evidence.source, evidence.line].join(":");
    if (recorded.has(key)) return;
    recorded.add(key);
    const positive = (text: string) =>
      norm(text)
        .replace(/[。！. ]/g, "")
        .replace(/(?:不|未|无法)(支持|允许|提供|启用|包含)/g, "$1");
    const prior = state.claims.find(
      (item) =>
        item.node === node.id &&
        positive(item.text) === positive(evidence.quote) &&
        /(?:不|未|无法)(支持|允许|提供|启用|包含)/.test(item.text) !==
          /(?:不|未|无法)(支持|允许|提供|启用|包含)/.test(evidence.quote),
    );
    claims.push({
      node: node.id,
      kind: prior ? "conflict" : facet === "待验证" ? "pending" : "excerpt",
      facet,
      text: evidence.quote,
      evidence,
      ...(prior
        ? { compares: prior.evidence, revision: "disputes" as const }
        : {}),
    });
  }
  for (const source of new Set(sources)) {
    const count = () =>
      nodes.length + claims.length + links.length + moves.length;
    const before = count();
    const stack: { node: Entry; depth: number }[] = [];
    let code = false,
      front = false;
    for (const [index, line] of wiki
      .source(source)
      .body.split(/\r?\n/)
      .entries()) {
      if (index === 0 && line.trim() === "---") {
        front = true;
        continue;
      }
      if (front) {
        if (line.trim() === "---") front = false;
        continue;
      }
      if (/^\s*(?:~~~|```)/.test(line)) {
        code = !code;
        continue;
      }
      if (code || !line.trim()) continue;
      const evidence = { source, line: index + 1, quote: line.trim() };
      const heading = line.match(/^(#{1,6})\s+(.+)/);
      if (heading) {
        const depth = heading[1].length;
        while (stack.length && stack.at(-1)!.depth >= depth) stack.pop();
        const title = label(heading[2]);
        if (!valid(title)) continue;
        const parent = stack.at(-1)?.node;
        const node = identify(title, evidence);
        if (parent) place(node, parent, evidence, true);
        stack.push({ node, depth });
        continue;
      }
      const current = stack.at(-1)?.node;
      const field = line
        .trim()
        .match(
          /^(?:[-*+]\s*)?(定义|动机|原理|方法|优势|适用场景|局限|实践|待验证)[：:]\s*(.+)$/,
        );
      if (current)
        record(
          current,
          evidence,
          field?.[1] as Plan["claims"][number]["facet"],
        );
      if (field) continue;
      for (const sentence of line.split(/[。；;！!]/)) {
        const input = label(sentence);
        const equation = input.match(
          /^([\p{L}][\p{L}\d _-]*)\s*[=＝]\s*([\p{L}][\p{L}\d _-]*(?:\s*[+＋]\s*[\p{L}][\p{L}\d _-]*)+)$/u,
        );
        const segment = equation
          ? equation[1] + "包含" + equation[2].replace(/[+＋]/g, "、")
          : input;
        if (!segment || /[?？]/.test(segment)) continue;
        const match = segment.match(
          /^(.+?)(下设|包括|包含|由|均属于|都属于|属于|均归入|都归入|归入|使用|采用|依赖|支持|不支持|未支持)(.+)$/,
        );
        if (!match) continue;
        const [, left, verb, right] = match;
        if (verb === "由" && !right.endsWith("组成")) continue;
        const reverse = /属于|归入/.test(verb);
        const main = label(reverse ? right : left);
        const parts = (reverse ? left : right)
          .replace(/组成$/, "")
          .split(/、|,|，|以及|和|与/)
          .map(label);
        if (!valid(main) || !parts.every(valid)) continue;
        const structure = reverse || /下设|包括|包含|由/.test(verb);
        const parent = identify(
          main,
          evidence,
          structure ? "category" : "topic",
        );
        if (current) place(parent, current, evidence, false);
        record(
          parent,
          evidence,
          structure ? "原理" : verb.endsWith("支持") ? undefined : "方法",
        );
        if (verb.endsWith("支持")) continue;
        for (const name of parts) {
          const child = identify(name, evidence);
          place(child, parent, evidence, structure);
          record(child, evidence, structure ? "原理" : "实践");
          if (structure) relate(child, parent, "part_of", evidence);
          else relate(parent, child, "uses", evidence);
        }
      }
    }
    if (count() > before) batch.add(source);
  }
  if (!batch.size)
    return {
      message: "未找到新的明确结构，原文已保留。可改用 Codex 或手动整理。",
    };
  check(nodes.length <= 500, "候选过多，请分批处理");
  const result = wiki.preview({
    workspace,
    base,
    nodes,
    moves,
    claims,
    links,
    batch: [...batch],
    reason: "本地规则提取标题、组成、使用关系与相反表述，请核对同名含义和范围",
  });
  return { ...result, warnings: [...warnings] };
}
