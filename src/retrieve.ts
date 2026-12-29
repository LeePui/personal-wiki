import { norm, pathOf, replaced, type State, type Evidence } from "./model.ts";
import { indexFor, rank } from "./engine.ts";
import type { Wiki } from "./store.ts";

export function neighborhood(
  state: State,
  queries: string[],
  seeds: string[] = [],
) {
  const selected = new Set(seeds);
  const index = indexFor(state);
  const scores = new Map<string, number>();
  for (const query of queries.slice(0, 16)) {
    const term = norm(query);
    if (!term) continue;
    for (const item of rank(state, term, index))
      scores.set(item.id, (scores.get(item.id) ?? 0) + item.score);
    for (const node of state.nodes) {
      const names = [
        node.title,
        ...node.aliases,
        ...(node.decision?.alternatives.map((item) => item.option) ?? []),
      ].map(norm);
      const weight = names.includes(term)
        ? 12
        : names.some((name) => term.includes(name) || name.includes(term))
          ? 4
          : node.decision && norm(JSON.stringify(node.decision)).includes(term)
            ? 2
            : 0;
      if (weight) scores.set(node.id, (scores.get(node.id) ?? 0) + weight);
    }
  }
  for (const [id] of [...scores]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 12))
    selected.add(id);
  const direct = new Set(selected);
  for (const link of state.links) {
    if (direct.has(link.from)) selected.add(link.to);
    if (direct.has(link.to)) selected.add(link.from);
  }
  const parents = new Set(
    state.nodes
      .filter((item) => direct.has(item.id) && item.parent)
      .map((item) => item.parent),
  );
  for (const item of state.nodes)
    if (parents.has(item.id) || direct.has(item.parent ?? ""))
      selected.add(item.id);
  for (const item of state.nodes)
    if (item.parent && parents.has(item.parent)) selected.add(item.id);
  return [...selected].slice(0, 28);
}

export function contextFor(
  wiki: Wiki,
  state: State,
  queries: string[],
  seeds: string[] = [],
  includeRaw = false,
) {
  const refs: Evidence[] = [];
  const cite = (evidence: Evidence) => {
    const existing = refs.findIndex(
      (item) =>
        item.source === evidence.source &&
        item.line === evidence.line &&
        item.quote === evidence.quote,
    );
    if (existing !== -1) return "E" + (existing + 1);
    const key = refs.push(evidence);
    return "E" + key;
  };
  const ids = neighborhood(state, queries, seeds);
  const entries = ids.map((id) => {
    const node = state.nodes.find((item) => item.id === id)!;
    const claims = state.claims.filter((item) => item.node === id);
    const ordered = claims
      .slice()
      .reverse()
      .sort((left, right) => {
        const relevance = (text: string) =>
          queries.some((query) => norm(text).includes(norm(query))) ? 1 : 0;
        return relevance(right.text) - relevance(left.text);
      });
    return {
      id,
      title: node.title,
      aliases: node.aliases,
      kind: node.kind,
      parent: node.parent,
      path: pathOf(state, id),
      locked: node.locked,
      decision: node.decision,
      date: node.date,
      ref: cite(node.evidence),
      claims: ordered.slice(0, 6).map((item) => ({
        ref: cite(item.evidence),
        kind: item.kind,
        facet: item.facet,
        text: item.text.slice(0, 400),
        date: item.date,
        scope: item.scope,
        revision: item.revision,
        compares: item.compares ? cite(item.compares) : undefined,
        support: item.support?.map(cite),
        replaced: replaced(state, item),
      })),
    };
  });
  const links = state.links
    .filter((item) => ids.includes(item.from) && ids.includes(item.to))
    .slice(0, 40)
    .map(({ evidence, ...item }) => ({ ...item, ref: cite(evidence) }));
  if (includeRaw) {
    const terms = queries.map(norm).filter((term) => term.length >= 2);
    const candidates = wiki
      .sources()
      .reverse()
      .flatMap((source) =>
        source.body.split(/\r?\n/).flatMap((quote, index) => {
          const score = terms.reduce(
            (sum, term) => sum + (norm(quote).includes(term) ? term.length : 0),
            0,
          );
          return score
            ? [
                {
                  score,
                  source: source.id,
                  line: index + 1,
                  quote: quote.trim().slice(0, 500),
                },
              ]
            : [];
        }),
      );
    for (const { score, ...item } of candidates
      .sort((left, right) => right.score - left.score)
      .slice(0, 12))
      cite(item);
  }
  const versions = new Map(
    wiki.sources().map((source) => [source.id, source.version]),
  );
  const evidence = refs.map((item, index) => ({
    ref: "E" + (index + 1),
    version: versions.get(item.source),
    line: item.line,
    quote: item.quote.slice(0, 600),
  }));
  return { refs, entries, links, evidence };
}
