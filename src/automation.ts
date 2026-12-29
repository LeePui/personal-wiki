import type { Wiki } from "./store.ts";
import { localPlan } from "./local.ts";
import { planSources, type Model } from "./planner.ts";

export async function growNewBranch(
  wiki: Wiki,
  sources: string[],
  model?: Model,
) {
  const { state } = wiki.current();
  const result = model
    ? await planSources(wiki, sources, model)
    : localPlan(wiki, sources);
  if (!("plan" in result) || !result.plan || result.status !== "pending")
    return result;
  const { plan } = result;
  const fresh = new Set(plan.nodes.map((node) => node.id));
  const previouslyUsed = new Set(
    [...state.nodes, ...state.claims, ...state.links].map(
      (item) => item.evidence.source,
    ),
  );
  const reason = (() => {
    if (
      !fresh.size ||
      plan.moves.length ||
      plan.edits.length ||
      plan.merges?.length ||
      plan.splits?.length
    )
      return "已有结构需要核对";
    if (plan.batch?.some((id) => previouslyUsed.has(id))) return "原文已被引用";
    if ("warnings" in result && result.warnings?.length) return "提案带有提醒";
    if (
      plan.nodes.some(
        (node) =>
          !node.provisional ||
          node.locked ||
          (node.parent && !fresh.has(node.parent)) ||
          !["topic", "category"].includes(node.kind),
      )
    )
      return "涉及既有目录或实践记录";
    if (
      plan.claims.some(
        (item) =>
          !fresh.has(item.node) ||
          item.compares ||
          !["excerpt", "fact"].includes(item.kind) ||
          item.facet === "待验证",
      )
    )
      return "涉及既有判断、推断或不确定内容";
    if (
      plan.links.some(
        (link) =>
          !fresh.has(link.from) ||
          !fresh.has(link.to) ||
          !["part_of", "uses", "is_a"].includes(link.type),
      )
    )
      return "关联需要核对";
    const evidence = [...plan.nodes, ...plan.claims, ...plan.links]
      .map((item) => item.evidence)
      .concat(plan.claims.flatMap((item) => item.support ?? []));
    if (evidence.some((item) => !sources.includes(item.source)))
      return "涉及旧证据";
    return "";
  })();
  if (reason) return { ...result, manual: reason };
  return {
    ...result,
    ...wiki.decide(result.token),
    status: "applied" as const,
  };
}
