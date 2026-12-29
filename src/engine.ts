import { norm, type State } from "./model.ts";

function vector(text: string) {
  const words = norm(text).match(/[a-z0-9]+|[\p{Script=Han}]{2,}/gu) ?? [];
  const terms = words.flatMap((word) =>
    /^[a-z0-9]/.test(word)
      ? [word]
      : Array.from({ length: word.length - 1 }, (_, index) =>
          word.slice(index, index + 2),
        ),
  );
  const counts = new Map<string, number>();
  for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
  const size = Math.sqrt(
    [...counts.values()].reduce((sum, count) => sum + count ** 2, 0),
  );
  return { counts, size };
}
export function indexFor(state: State) {
  const claims = Map.groupBy(state.claims, (item) => item.node);
  return state.nodes.map((node) => ({
    node,
    doc: vector(
      [
        node.title,
        ...node.aliases,
        ...(claims.get(node.id) ?? []).map((item) => item.text),
      ].join(" "),
    ),
  }));
}
export function rank(state: State, text: string, index = indexFor(state)) {
  const query = vector(text);
  return index
    .map(({ node, doc }) => {
      const shared = [...query.counts.keys()].filter((term) =>
        doc.counts.has(term),
      );
      const score =
        shared.reduce(
          (sum, term) => sum + query.counts.get(term)! * doc.counts.get(term)!,
          0,
        ) / (query.size * doc.size || 1);
      return { id: node.id, score, shared };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 8);
}
export function inspect(state: State) {
  const issues = [];
  const index = indexFor(state);
  for (const node of state.nodes) {
    const children = state.nodes.filter((child) => child.parent === node.id);
    if (children.length >= 6)
      issues.push({ id: node.id, message: "同级条目较多，建议检查缺失层级" });
    const claims = state.claims.filter((item) => item.node === node.id);
    if (
      !children.length &&
      !node.parent &&
      !state.links.some((link) => link.from === node.id || link.to === node.id)
    )
      issues.push({
        id: node.id,
        message: "孤立主题，可考虑补充上级或跨领域关联",
      });
    const summary = claims.findLastIndex((item) => item.facet === "综合理解");
    if (summary >= 0 && summary < claims.length - 1)
      issues.push({
        id: node.id,
        message: "综合理解后又有新证据，建议重新核对",
      });
    if (
      new Set(claims.map((item) => item.evidence.source)).size >= 3 &&
      summary < 0
    )
      issues.push({ id: node.id, message: "已有多个来源，可以综合归纳" });
    const positive = claims.filter((item) => !/(不|未|无|否)/.test(item.text));
    if (
      claims.some(
        (item) =>
          /(不|未|无|否)/.test(item.text) &&
          positive.some(
            (old) =>
              old.text.replace(/[。， ]/g, "") ===
              item.text.replace(/[不未无否。， ]/g, ""),
          ),
      )
    )
      issues.push({
        id: node.id,
        message: "存在相反表述，请核对证据与适用范围",
      });
    for (const match of rank(
      state,
      [node.title, ...claims.map((item) => item.text)].join(" "),
      index,
    )) {
      if (
        match.id > node.id &&
        match.score >= 0.25 &&
        !state.links.some(
          (link) =>
            [link.from, link.to].includes(node.id) &&
            [link.from, link.to].includes(match.id),
        )
      )
        issues.push({
          id: node.id,
          to: match.id,
          message: "可能相关 · " + match.shared.slice(0, 4).join("、"),
        });
    }
  }
  return issues;
}
