export const relations = {
  related: "关联",
  uses: "使用",
  part_of: "属于",
  is_a: "是一种",
  implements: "实现",
  solves: "解决",
  informs: "提供依据",
  validates: "验证",
  contradicts: "矛盾",
  supersedes: "取代",
};
export function diagram(state, focus, escape, action = "focus", fresh = []) {
  const byId = new Map(state.nodes.map((node) => [node.id, node]));
  const children = Map.groupBy(state.nodes, (node) => node.parent);
  const attr = action === "focus" ? "data-act" : "data-action";
  const small = state.nodes.length <= 18;
  const shown = new Set();
  if (small) for (const node of state.nodes) shown.add(node.id);
  else {
    let branch = byId.get(focus);
    for (
      let depth = 0;
      branch && depth < 3;
      depth++, branch = byId.get(branch.parent)
    )
      shown.add(branch.id);
    for (const node of children.get(focus) ?? []) shown.add(node.id);
    for (const node of (children.get(byId.get(focus)?.parent) ?? []).slice(
      0,
      5,
    ))
      shown.add(node.id);
  }
  const positions = new Map();
  const spacing = 138;
  let leaves = 0,
    depth = 0;
  function layout(node, level) {
    const sub = (children.get(node.id) ?? []).filter((child) =>
      shown.has(child.id),
    );
    const centers = sub.map((child) => layout(child, level + 1));
    const center = centers.length
      ? (centers[0] + centers.at(-1)) / 2
      : (leaves++ + 0.5) * spacing;
    depth = Math.max(depth, level);
    positions.set(node.id, [center, level * 92 + 44]);
    return center;
  }
  for (const node of state.nodes)
    if (shown.has(node.id) && !shown.has(node.parent)) layout(node, 0);
  const width = Math.max(spacing, leaves * spacing),
    height = 88 + depth * 92;
  const routes = [],
    cards = [];
  const chain = new Set();
  for (let node = byId.get(focus); node; node = byId.get(node.parent))
    chain.add(node.id);
  for (const [id, [left, top]] of positions) {
    const node = byId.get(id);
    if (positions.has(node.parent)) {
      const [parentLeft, parentTop] = positions.get(node.parent);
      const mid = (top + parentTop) / 2;
      routes.push(
        `<path d="M${parentLeft} ${parentTop}V${mid}H${left}V${top}" class="${chain.has(id) || node.parent === focus ? "near" : ""}"/>`,
      );
    }
    const title = Array.from(node.title);
    const limit = /[^\x00-\x7F]/.test(node.title) ? 7 : 11;
    const lines = [title.slice(0, limit).join("")];
    if (title.length > limit)
      lines.push(
        title.slice(limit, limit * 2 - 1).join("") +
          (title.length >= limit * 2 ? "…" : ""),
      );
    const style =
      id === focus
        ? "active"
        : fresh.includes(id)
          ? "fresh"
          : node.kind === "decision"
            ? "work"
            : "";
    cards.push(
      `<g tabindex="0" role="button" aria-label="${escape(node.title)}" ${attr}="${action}" data-key="${id}" class="${style}" transform="translate(${left},${top})"><title>${escape(node.title)}</title><rect x="-64" y="-26" width="128" height="52" rx="10"/>${lines.map((label, index) => `<text y="${lines.length === 1 ? 5 : index ? 15 : -5}">${escape(label)}</text>`).join("")}</g>`,
    );
  }
  const links = state.links.filter(
    (link) =>
      (small || link.from === focus || link.to === focus) &&
      (positions.has(link.from) || positions.has(link.to)),
  );
  const bridges = links.flatMap((link) => {
    const start = positions.get(link.from),
      end = positions.get(link.to);
    if (
      !start ||
      !end ||
      Math.abs(start[1] - end[1]) < 80 ||
      !small ||
      links.length > 8 ||
      byId.get(link.from).parent === link.to ||
      byId.get(link.to).parent === link.from
    )
      return [];
    const [left, top] = start[1] < end[1] ? start : end;
    const [right, bottom] = start[1] < end[1] ? end : start;
    const offset = left <= right ? 66 : -66;
    const channel = left + offset;
    return [
      `<path class="bridge" d="M${left} ${top + 26} V${top + 34} H${channel} V${bottom - 34} H${right + offset / 3} V${bottom - 26}"/>`,
    ];
  });
  const target = (id) =>
    `<button ${attr}="${action}" data-key="${id}" class="chip">${escape(byId.get(id)?.title)}</button>`;
  return `<div class="canvas"><svg class="diagram ${leaves <= 7 ? "compact" : ""}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-label="${small ? "知识层级" : "当前分支"}">${routes.join("")}${bridges.join("")}${cards.join("")}</svg></div><div class="edges">${links.map((link) => `<div class="semantic"><div>${target(link.from)} <span>┄ ${relations[link.type]} →</span> ${target(link.to)}</div><small>${escape(link.reason)}</small></div>`).join("")}</div>`;
}
