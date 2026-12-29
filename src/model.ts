import { z } from "zod";
import { createHash } from "node:crypto";

export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
const id = z.string().regex(/^n-[a-z0-9-]{1,64}$/);
const title = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\r\n\[\]|#^<>]+$/);
const text = z.string().trim().min(1);
const evidence = z.strictObject({
  source: z.string(),
  line: z.int().positive(),
  quote: text,
});
const entry = z.strictObject({
  id,
  title,
  parent: id.nullable(),
  aliases: z.array(title).default([]),
  kind: z.enum([
    "category",
    "topic",
    "project",
    "requirement",
    "decision",
    "result",
    "reflection",
  ]),
  provisional: z.boolean().default(true),
  locked: z.boolean().default(false),
  evidence,
  date: z.iso.date().optional(),
  decision: z
    .strictObject({
      constraints: text,
      choice: text,
      alternatives: z.array(
        z.strictObject({ option: text, reason: text.optional() }),
      ),
      expected: text.optional(),
      verify: text.optional(),
    })
    .optional(),
});
const claim = z.strictObject({
  node: id,
  facet: z
    .enum([
      "综合理解",
      "定义",
      "动机",
      "原理",
      "方法",
      "适用场景",
      "优势",
      "局限",
      "实践",
      "个人理解",
      "待验证",
    ])
    .optional(),
  text,
  kind: z.enum([
    "excerpt",
    "fact",
    "judgment",
    "inference",
    "conflict",
    "pending",
  ]),
  evidence,
  scope: text.optional(),
  support: z.array(evidence).max(24).optional(),
  compares: evidence.optional(),
  revision: z.enum(["disputes", "replaces", "confirms"]).optional(),
  date: z.iso.date().optional(),
});
const edge = z.strictObject({
  from: id,
  to: id,
  type: z.enum([
    "related",
    "part_of",
    "is_a",
    "uses",
    "implements",
    "solves",
    "informs",
    "validates",
    "contradicts",
    "supersedes",
  ]),
  reason: text,
  evidence,
});
export const planSchema = z.strictObject({
  batch: z.array(z.string()).optional(),
  workspace: z.uuid(),
  base: z.int().nonnegative(),
  reason: text,
  nodes: z.array(entry).default([]),
  moves: z
    .array(
      z.strictObject({ id, from: id.nullable(), to: id.nullable(), evidence }),
    )
    .default([]),
  claims: z.array(claim).default([]),
  links: z.array(edge).default([]),
  merges: z.array(z.strictObject({ from: id, to: id })).optional(),
  splits: z
    .array(
      z.strictObject({
        from: id,
        to: id,
        claims: z.array(z.int().nonnegative()).min(1),
      }),
    )
    .optional(),
  edits: z
    .array(
      z.strictObject({
        id,
        title: title.optional(),
        aliases: z.array(title).optional(),
        provisional: z.boolean().optional(),
        locked: z.boolean().optional(),
      }),
    )
    .default([]),
});
export type Plan = z.infer<typeof planSchema>;
export type Entry = z.infer<typeof entry>;
export type Evidence = z.infer<typeof evidence>;
export type State = {
  processed?: string[];
  nodes: Entry[];
  claims: Plan["claims"];
  links: Plan["links"];
  redirects?: Record<string, string>;
};
export const norm = (value: string) =>
  value.normalize("NFKC").toLowerCase().trim();
export function trail(state: State, key: string) {
  const path: Entry[] = [];
  const seen = new Set<string>();
  let next: string | null = key;
  while (next) {
    check(!seen.has(next), "目录成环");
    seen.add(next);
    const node: Entry | undefined = state.nodes.find(
      (item) => item.id === next,
    );
    check(node, "节点不存在 " + next);
    path.unshift(node);
    next = node.parent;
  }
  return path;
}
export const pathOf = (state: State, key: string) =>
  trail(state, key)
    .map((item) => item.title)
    .join(" → ");
export function change(
  before: State,
  plan: Plan,
  verify: (ev: Evidence) => void,
) {
  const state = structuredClone(before);
  const find = (key: string) => {
    const node = state.nodes.find((item) => item.id === key);
    check(node, "节点不存在 " + key);
    return node;
  };
  for (const node of plan.nodes) {
    check(!state.nodes.some((item) => item.id === node.id), "重复 ID");
    check(
      (node.kind === "decision") === Boolean(node.decision),
      "决策字段缺失或类型不符",
    );
    verify(node.evidence);
    for (const option of node.decision?.alternatives ?? []) {
      if (option.reason)
        check(
          node.evidence.quote.includes(option.reason),
          "未选理由必须摘自决策引文",
        );
    }
    state.nodes.push(structuredClone(node));
  }
  for (const edit of plan.edits) Object.assign(find(edit.id), edit);
  for (const move of plan.moves) {
    const node = find(move.id);
    check(node.parent === move.from, "原父节点不符");
    verify(move.evidence);
    node.parent = move.to;
  }
  for (const split of plan.splits ?? []) {
    check(
      split.from !== split.to &&
        !find(split.from).locked &&
        !find(split.from).decision,
      "无法拆分",
    );
    find(split.to);
    for (const index of split.claims) {
      const item = state.claims[index];
      check(item?.node === split.from, "主张归属错误");
      item.node = split.to;
    }
  }
  for (const merge of plan.merges ?? []) {
    const old = find(merge.from),
      target = find(merge.to);
    check(
      old !== target &&
        !old.locked &&
        !old.decision &&
        !target.decision &&
        old.kind === target.kind,
      "仅可合并同类型非决策节点",
    );
    target.aliases.push(old.title, ...old.aliases);
    state.nodes = state.nodes.filter((item) => item !== old);
    for (const child of state.nodes)
      if (child.parent === old.id) child.parent = target.id;
    for (const claim of state.claims)
      if (claim.node === old.id) claim.node = target.id;
    for (const link of state.links) {
      if (link.from === old.id) link.from = target.id;
      if (link.to === old.id) link.to = target.id;
    }
    state.links = state.links.filter((item) => item.from !== item.to);
    const redirects = (state.redirects ??= {});
    for (const key of Object.keys(redirects))
      if (redirects[key] === old.id) redirects[key] = target.id;
    redirects[old.id] = target.id;
  }
  const names = new Map<string, string>();
  for (const node of state.nodes) {
    check(!state.redirects?.[node.id], "旧 ID 已保留");
    trail(state, node.id);
    for (const label of [node.title, ...node.aliases]) {
      const key = norm(label);
      check(
        !names.has(key) || names.get(key) === node.id,
        "名称或别名歧义，请添加限定词 " + label,
      );
      names.set(key, node.id);
    }
  }
  const existingClaims = new Set(
    state.claims.map((item) => JSON.stringify(item)),
  );
  for (const item of plan.claims) {
    find(item.node);
    check(
      item.facet !== "综合理解" || item.kind === "inference",
      "综合理解应标为推断",
    );
    check(
      item.facet !== "个人理解" || item.kind === "judgment",
      "个人理解应标为判断",
    );
    verify(item.evidence);
    for (const source of item.support ?? []) verify(source);
    check(!!item.compares === !!item.revision, "修订需标明对照证据和修订类型");
    if (item.compares) {
      const prior = item.compares;
      verify(prior);
      check(
        before.claims.some(
          (old) => old.node === item.node && sameEvidence(old.evidence, prior),
        ) && !sameEvidence(item.evidence, prior),
        "修订必须指向同一节点的既有主张",
      );
      if (item.revision === "replaces") {
        check(
          before.claims.filter(
            (old) =>
              old.node === item.node &&
              old.facet !== "综合理解" &&
              sameEvidence(old.evidence, prior),
          ).length === 1,
          "该引文对应多条主张，请以冲突形式保留并人工核对",
        );
        check(!find(item.node).decision, "历史决策不可替换");
      }
    }
    check(!existingClaims.has(JSON.stringify(item)), "重复主张");
    existingClaims.add(JSON.stringify(item));
    state.claims.push(item);
  }
  for (const link of plan.links) {
    find(link.from);
    find(link.to);
    verify(link.evidence);
    check(
      link.from !== link.to &&
        !state.links.some(
          (old) =>
            old.from === link.from &&
            old.to === link.to &&
            old.type === link.type &&
            old.evidence.source === link.evidence.source,
        ),
      "重复或自引用关系",
    );
    state.links.push(link);
  }
  const paths = state.nodes.flatMap((node) => {
    const old = before.nodes.find((item) => item.id === node.id);
    const from = old ? pathOf(before, node.id) : null;
    const to = pathOf(state, node.id);
    if (old?.locked)
      check(
        from === to &&
          JSON.stringify(trail(before, node.id).map((item) => item.id)) ===
            JSON.stringify(trail(state, node.id).map((item) => item.id)),
        "路径已锁定",
      );
    return from === to ? [] : [{ id: node.id, from, to }];
  });
  check(JSON.stringify(before) !== JSON.stringify(state), "没有变更");
  if (plan.batch?.length) {
    const used = new Set(
      [...plan.nodes, ...plan.claims, ...plan.moves, ...plan.links].map(
        (item) => item.evidence.source,
      ),
    );
    check(
      plan.batch.every((id) => used.has(id)),
      "未引用的原文不能标记为已整理",
    );
    state.processed = [
      ...new Set([...(before.processed ?? []), ...plan.batch]),
    ];
  }
  for (const merge of plan.merges ?? []) {
    const target = state.redirects![merge.from];
    if (before.nodes.some((item) => item.id === merge.from))
      paths.push({
        id: merge.from,
        from: pathOf(before, merge.from),
        to: pathOf(state, target),
      });
  }
  return {
    state,
    paths,
    affected: before.links.filter((link) =>
      paths.some((path) => [link.from, link.to].includes(path.id)),
    ),
  };
}
export function sameEvidence(left: Evidence, right: Evidence) {
  return (
    left.source === right.source &&
    left.line === right.line &&
    left.quote === right.quote
  );
}
export function replaced(state: State, claim: State["claims"][number]) {
  if (claim.facet === "综合理解") return false;
  return state.claims.some(
    (other) =>
      other.node === claim.node &&
      other.revision === "replaces" &&
      other.compares &&
      sameEvidence(other.compares, claim.evidence),
  );
}
