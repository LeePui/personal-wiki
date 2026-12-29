import {
  article,
  raw,
  seedTexts,
  baseline,
  addition,
  examples,
} from "./sample.js";
import { diagram, relations } from "./network.js";

const get = (selector) => document.querySelector(selector);
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) => "&#" + char.charCodeAt(0) + ";",
  );
const button = (act, label, key = "", style = "") =>
  `<button data-act="${act}" data-key="${escape(key)}" class="${style}">${escape(label)}</button>`;
const options = (items, value) =>
  items
    .map(
      ([key, title]) =>
        `<option value="${escape(key)}" ${key === value ? "selected" : ""}>${escape(title)}</option>`,
    )
    .join("");
const library = get("#library"),
  dialog = get("dialog"),
  view = get("#view");
const spaces = JSON.parse(localStorage.vaults || '["个人知识库"]');
const demoId = (localStorage.studioDemo ||= "studio-" + crypto.randomUUID());
library.innerHTML = options(
  [[demoId, "Agent · 离线示例"], ...spaces.map((name) => [name, name])],
  demoId,
);
let space = demoId,
  data,
  focus,
  source,
  tab = 0,
  proposal,
  conversation = [],
  line = 1,
  noticeTimer;
const demo = () => space === demoId;
const find = (id) => data.state.nodes.find((node) => node.id === id);
const doc = (id) => data.sources.find((item) => item.id === id);
const selected = () => find(focus);
const grew = () => demo() && !!find("n-swap");
const chip = (id) =>
  button(
    "focus",
    find(id)?.title ?? id,
    id,
    id === focus ? "selected" : "chip",
  );
let destination = JSON.parse(sessionStorage.wikiTarget || "null");
sessionStorage.removeItem("wikiTarget");
if (destination && spaces.includes(destination.space))
  library.value = destination.space;
else if (
  location.hash === "#current" &&
  spaces.includes(localStorage.activeVault)
)
  library.value = localStorage.activeVault;
const drafts = new Map();
const draftKey = () => JSON.stringify([space, source, focus]);
view.addEventListener("input", (event) => {
  if (["query", "thought"].includes(event.target.id))
    drafts.set(draftKey(), {
      query: get("#query")?.value,
      thought: get("#thought")?.value,
    });
});
let filterHistory = false,
  readingRender = 0;
const latest = () => data.history.at(-1)?.event.plan;
const jump = () =>
  `<select id="jump" aria-label="定位概念">${options(
    data.state.nodes.map((node) => [node.id, node.title]),
    focus,
  )}</select>`;
const kinds = {
  fact: "事实",
  excerpt: "原文",
  inference: "推断",
  pending: "待验证",
  judgment: "判断",
  conflict: "冲突",
};
const revisions = { replaces: "替代", disputes: "质疑", confirms: "印证" };
const cite = (evidence, label) =>
  button(
    "cite",
    label ||
      doc(evidence.source)?.origin +
        " · v" +
        doc(evidence.source)?.version +
        " · L" +
        evidence.line,
    evidence.source + ":" + evidence.line,
    "cite",
  );
const cites = (item) =>
  [item.evidence, ...(item.support ?? [])].map((ev) => cite(ev)).join(" ") +
  (item.compares
    ? cite(item.compares, revisions[item.revision] + "旧证据")
    : "");
const note = (title, body) => api("note", { title, body });
const preview = (plan) =>
  api("preview", { base: data.base, workspace: data.workspace, ...plan });
async function api(action, value, ai = false) {
  const response = await fetch("/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(ai ? { "X-Wiki-AI": "confirmed" } : {}),
    },
    body: JSON.stringify({ space, action, value }),
  });
  if (response.ok && action === "export") return response.blob();
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
function notice(text) {
  const output = get("output");
  output.hidden = false;
  output.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (output.hidden = true), 4500);
}
function popup(content) {
  get("#detail").innerHTML = content;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
async function run(task) {
  if (library.disabled) return;
  library.disabled = true;
  view.inert = true;
  get("#tabs").inert = true;
  get("#detail").inert = true;
  try {
    await task();
  } catch (error) {
    if (dialog.open) {
      const message = document.createElement("p");
      message.textContent = error.message;
      get("#detail").prepend(message);
    } else notice(error.message);
  } finally {
    library.disabled = false;
    view.inert = false;
    get("#tabs").inert = false;
    get("#detail").inert = false;
  }
}
async function openLibrary() {
  const next = library.value;
  const previous = space;
  space = next;
  try {
    let loaded = await api("load");
    if (demo() && !loaded.base) {
      const ids = [];
      for (const [title, lines] of seedTexts)
        ids.push((await note(title, lines.join("\n"))).id);
      await note(article, raw.join("\n"));
      const initial = await api("preview", {
        base: 0,
        workspace: loaded.workspace,
        ...baseline(ids),
      });
      await api("apply", initial.token);
      loaded = await api("load");
    }
    data = loaded;
    if (!demo()) localStorage.activeVault = space;
    history.replaceState(
      null,
      "",
      demo() ? "/studio.html" : "/studio.html#current",
    );
  } catch (error) {
    space = previous;
    library.value = previous;
    throw error;
  }
  source = demo()
    ? data.sources.find((item) => item.origin === article).id
    : (data.queue[0] ?? data.sources.at(-1)?.id);
  focus = demo() ? "n-eval" : data.state.nodes[0]?.id;
  tab = 0;
  filterHistory = false;
  if (destination?.space === space) {
    if (find(destination.focus)) focus = destination.focus;
    if (doc(destination.source)) {
      source = destination.source;
      tab = 1;
    }
  }
  destination = null;
  resetReading();
  render();
}
function resetReading() {
  conversation = [];
  line =
    (doc(source)
      ?.body.split(/\r?\n/)
      .findIndex((text) => text.trim()) ?? 0) + 1;
}
function heading(title, actions = "") {
  return `<div class="heading"><div><small>${demo() ? "虚构案例 · 离线体验" : escape(space)}　/　版本 ${data.base}</small><h1>${escape(title)}</h1></div><div class="actions">${actions}</div></div>`;
}
function render() {
  get("#tabs").innerHTML = ["知识脉络", "协同阅读", "演化记录"]
    .map((title, index) =>
      button("tab", title, index, tab === index ? "current" : ""),
    )
    .join("");
  view.innerHTML = [mapPage, readingPage, historyPage][tab]();
  const generation = ++readingRender;
  if (tab === 1 && source) {
    if (!demo() && selected())
      api("related", source)
        .then((hits) => {
          if (generation !== readingRender || !hits.length) return;
          get("#related").innerHTML =
            "<h3>文中相关主题</h3>" +
            hits
              .filter((item) => find(item.id))
              .slice(0, 5)
              .map((item) =>
                button(
                  "compare",
                  find(item.id).title,
                  item.id,
                  item.id === focus ? "selected" : "chip",
                ),
              )
              .join(" ");
        })
        .catch(() => {});
    const draft = drafts.get(draftKey());
    for (const field of ["query", "thought"])
      if (get("#" + field)) get("#" + field).value = draft?.[field] ?? "";
  }
  centerDiagram();
}
function centerDiagram() {
  const canvas = get(".canvas"),
    active = get(".diagram .active");
  if (canvas && active)
    canvas.scrollLeft +=
      active.getBoundingClientRect().left -
      canvas.getBoundingClientRect().left -
      canvas.clientWidth / 2 +
      active.getBoundingClientRect().width / 2;
}
window.addEventListener("resize", centerDiagram);
function path(id) {
  const parts = [];
  for (let node = find(id); node; node = find(node.parent))
    parts.unshift(chip(node.id));
  return parts.join(" <span>›</span> ");
}
function connections(id) {
  return data.state.links
    .filter((link) => link.from === id || link.to === id)
    .map(
      (link) =>
        `<div class="connection">${chip(link.from)}　${relations[link.type]} →　${chip(link.to)}<p>${escape(link.reason)}</p>${cite(link.evidence)}</div>`,
    )
    .join("");
}
function liveTree() {
  const children = Map.groupBy(data.state.nodes, (node) => node.parent);
  function branch(parent) {
    return (
      "<ul>" +
      (children.get(parent) ?? [])
        .map(
          (node) =>
            "<li>" +
            chip(node.id) +
            (children.has(node.id) ? branch(node.id) : "") +
            "</li>",
        )
        .join("") +
      "</ul>"
    );
  }
  return `<details class="tree"><summary>展开完整目录</summary>${branch(null)}</details>`;
}
function concept() {
  const node = selected();
  const claims = data.state.claims.filter((item) => item.node === focus);
  const summaries = claims.filter((item) => item.facet === "综合理解");
  const summary = summaries.at(-1);
  const outdated = summary && summary !== claims.at(-1);
  const groups = Map.groupBy(
    claims.filter((item) => item.facet !== "综合理解"),
    (item) => item.facet ?? kinds[item.kind],
  );
  const children = data.state.nodes.filter((child) => child.parent === focus);
  const decision = node.decision;
  const links = connections(focus);
  const sections = Array.from(
    groups,
    ([name, items]) =>
      `<section><h3>${name}</h3>${items
        .map((item) => {
          const replaced = claims.some(
            (other) =>
              other.revision === "replaces" &&
              JSON.stringify(other.compares) === JSON.stringify(item.evidence),
          );
          const label = replaced
            ? "已被替代"
            : item.facet &&
                item.facet !== kinds[item.kind] &&
                item.kind !== "excerpt"
              ? kinds[item.kind]
              : "";
          return `<div class="claim ${replaced ? "obsolete" : data.base > 1 && latest()?.claims.some((fresh) => fresh.node === item.node && fresh.text === item.text && fresh.evidence.source === item.evidence.source) ? "new" : ""}">${label ? "<small>" + label + "</small> " : ""}${escape(item.text)}${item.scope ? "<small>　" + escape(item.scope) + "</small>" : ""}<div>${cites(item)}</div></div>`;
        })
        .join("")}</section>`,
  ).join("");
  return `<article class="card concept"><div class="path">${path(focus)}</div><h2>${escape(node.title)} ${node.provisional ? "<small>暂定</small>" : ""}</h2>
 <small>${escape(node.date)} ${escape(node.aliases.join(" · "))}</small>
 <div class="actions">${data.ai ? button("synthesize", summary ? "重新综合" : "AI 综合理解") : ""}${button("history", "查看演化")}${!demo() && data.ai ? button("organize", "整理分支") : ""}</div>
 ${
   summary
     ? `<section class="insight"><h3>综合理解 · 模型推断</h3><p>${escape(summary.text)}</p>${cites(summary)}<small>　${outdated ? "已有新证据，请重新核对" : "基于生成时的资料"}</small>${
         summaries.length > 1
           ? "<details><summary>以往的综合理解</summary>" +
             summaries
               .slice(0, -1)
               .map((item) => "<p>" + escape(item.text) + "</p>" + cites(item))
               .join("") +
             "</details>"
           : ""
       }</section>`
     : ""
 }
 ${decision ? `<section><h3>当时的决策</h3><p>${escape(decision.constraints)}</p><b>${escape(decision.choice)}</b>${decision.alternatives.map((option) => `<p>未选「${escape(option.option)}」 · ${escape(option.reason ?? "原因未记录")}</p>`).join("")}<p>预期 · ${escape(decision.expected ?? "尚未记录")}</p><p>验证方式 · ${escape(decision.verify ?? "尚未记录")}</p>${cite(node.evidence)}</section>` : ""}
 ${sections || "<p>" + escape(node.evidence.quote) + "</p>" + cite(node.evidence)}
 ${children.length ? "<section><h3>继续深入</h3>" + children.map((child) => chip(child.id)).join(" ") + "</section>" : ""}
 ${links ? "<section><h3>关联与依据</h3>" + links + "</section>" : ""}</article>`;
}
function mapPage() {
  const actions =
    (grew() ? button("reset", "重看原来的脉络") : "") +
    (source
      ? button("tab", grew() ? "重读文章 →" : "共读新文章 →", 1, "primary")
      : "");
  const recent = latest();
  const affected = recent
    ? [
        ...new Set([
          ...recent.claims.map((item) => item.node),
          ...recent.nodes.map((node) => node.id),
          ...recent.moves.map((move) => move.id),
          ...recent.links.flatMap((link) => [link.from, link.to]),
        ]),
      ].filter(find)
    : [];
  const headingHtml =
    heading(demo() ? "Agent 的知识脉络" : "知识脉络", actions) +
    (demo()
      ? ""
      : `<div class="toolbar">${button("add", "＋ 收录原文")}${button("search", "搜索与提问")}${button("review", "待核对 · " + (data.unverified.length + data.attention.length + data.reviews.filter((item) => item.plan.base === data.base).length))}${button("export", "导出 Obsidian 副本")}</div>`);
  if (!selected())
    return (
      headingHtml +
      '<div class="card empty">' +
      (source
        ? "选一篇文章开始阅读，预览它能长出哪些概念。"
        : "请先回工作台，在原文库采集 Obsidian 笔记。") +
      "</div>"
    );
  return (
    headingHtml +
    `<div class="columns"><div class="card board"><div class="between"><strong>${demo() ? "技术与实践" : jump()}</strong><small>${data.state.nodes.length} 个节点 · ${data.state.links.length} 条关联</small></div>
 ${diagram(data.state, focus, escape, "focus", data.base > 1 ? latest()?.nodes.map((node) => node.id) : [])}${demo() ? "" : liveTree()}
 ${!demo() && recent && affected.length ? `<div class="insight"><b>本次变化</b><p>${escape(recent.reason)}</p>${affected.slice(0, 12).map(chip).join(" ")} ${button("tab", "查看全部 →", 2, "text")}</div>` : ""}
 ${demo() ? `<div class="insight"><b>${grew() ? "本次变化" : "从技术回到实践"}</b><p>${grew() ? "新增「顺序交换测试」。Eval 补充了局限和待验证问题，客服试点原有的决策理由仍然保留。" : "客服试点为什么允许模型比较表达质量，却不用它单独决定能否上线？"}</p>${button("focus", "查看上线门槛 →", "n-gate", "text")}</div>` : ""}</div>${concept()}</div>`
  );
}

function paragraphs(id, highlight, interactive = false) {
  return doc(id)
    .body.split(/\r?\n/)
    .map((text, index) => {
      if (!text.trim()) return "";
      const tag = interactive ? "button" : "div";
      return `<${tag} class="paragraph ${index + 1 === highlight ? "chosen" : ""}" ${interactive ? 'data-act="line" data-key="' + (index + 1) + '"' : ""}><small>L${index + 1}</small><span>${escape(text)}</span></${tag}>`;
    })
    .join("");
}
function readingPage() {
  if (!source)
    return (
      heading("协同阅读") +
      '<div class="card empty">请先在工作台添加原文。</div>'
    );
  const current = doc(source);
  const action =
    (!demo() ? button("local", "本地提取") : "") +
    (grew()
      ? button("tab", "查看变化 →", 2, "primary")
      : demo() || data.ai
        ? button(
            "grow",
            demo() ? "预览脉络变化 →" : "AI 整理这篇文章 →",
            "",
            "primary",
          )
        : "");
  const prior = data.state.claims
    .filter(
      (item) =>
        item.node === focus &&
        item.evidence.source !== source &&
        !data.state.claims.some(
          (other) =>
            other.node === item.node &&
            other.revision === "replaces" &&
            JSON.stringify(other.compares) === JSON.stringify(item.evidence),
        ),
    )
    .slice(-2);
  return (
    heading("协同阅读", action) +
    `<div class="columns">
 <article class="card reading">${
   demo()
     ? "<small>实验记录　/　虚构原文</small>"
     : `<select id="source" aria-label="选择文章">${options(
         data.sources.map((item) => [
           item.id,
           item.origin + " · v" + item.version,
         ]),
         source,
       )}</select>`
 }
 <h2>${escape(current.origin)}</h2><small>点选段落，供追问和个人理解引用</small>${paragraphs(source, line, true)}</article>
 <article class="card companion"><div id="related"></div>
 ${selected() ? `<small>对照已有知识</small> ${demo() ? "" : jump()}<div class="path">${path(focus)}</div>${prior.map((item) => `<p><small>${kinds[item.kind]}　</small>${escape(item.text)} ${cite(item.evidence)}</p>`).join("")}` : ""}
 <section><h3>${demo() ? "试读 · 预设问答" : data.ai ? "与 AI 共读" : "已关闭 AI"}</h3>
 ${demo() ? examples.map(([question], index) => button("example", question, index, "question")).join("") : ""}
 <div id="thread">${thread()}</div>
 ${data.ai ? `<textarea id="query" maxlength="2000" placeholder="${demo() ? "也可以调用真实模型自由提问" : "这篇文章和我以前的做法有哪些不同？"}" aria-label="共读问题"></textarea>${button("ask", "用 " + data.ai + " 提问")}` : ""}</section>
 ${
   selected()
     ? `<section><h3>摘录到 ${escape(selected().title)}</h3><select id="facet" aria-label="摘录维度">${options(
         [
           "定义",
           "动机",
           "原理",
           "方法",
           "适用场景",
           "优势",
           "局限",
           "实践",
           "待验证",
         ].map((name) => [name, name]),
         "方法",
       )}</select> ${button("excerpt", "预览选中段落")}<h3>我的理解 · ${escape(selected().title)}</h3><textarea id="thought" maxlength="3000" aria-label="我的理解" placeholder="我会怎样用在自己的项目里？"></textarea>${button("thought", "预览个人理解")} <small id="support">依据 L${line}</small></section>`
     : ""
 }</article></div>`
  );
}
function thread() {
  return conversation
    .map(
      ({ question, answer, citations, preset }, index) =>
        `<div class="reply"><b>${escape(question)}</b><small>　${preset ? "示例回答" : data.ai}</small><p>${escape(answer)}</p>${citations.map(({ key, evidence }) => cite(evidence, key)).join(" ")} ${selected() ? button("keep", "保存为推断", index, "text") : ""}</div>`,
    )
    .join("");
}
function appendAnswer(message) {
  conversation.push(message);
  get("#thread").innerHTML = thread();
  get("#thread").lastElementChild.scrollIntoView({ block: "nearest" });
}
function changes(event) {
  const { plan, paths } = event;
  if (!plan) return "恢复至版本 " + Number(event.restore);
  const title = (id) =>
    escape(
      plan.nodes.find((node) => node.id === id)?.title ??
        event.labels?.[id] ??
        find(id)?.title ??
        id,
    );
  return `<h3>${escape(plan.reason)}</h3>
 ${paths.map((item) => `<p>${item.from ? "调整　" + escape(item.from) + "　→　" : "新增　"}<b>${escape(item.to)}</b></p>`).join("")}
 ${plan.nodes.map((node) => `<div>${title(node.id)}　${cite(node.evidence)}${node.decision ? `<p>当时选择　${escape(node.decision.choice)}</p><p>约束　${escape(node.decision.constraints)}</p>${node.decision.alternatives.map((item) => "<p>未选 " + escape(item.option) + " · " + escape(item.reason ?? "原因未知") + "</p>").join("")}` : ""}</div>`).join("")}
 ${plan.edits.map((edit) => "<p>编辑　" + title(edit.id) + " " + escape(edit.title) + " " + escape(edit.aliases?.join("、")) + (edit.locked === true ? " · 固定路径" : edit.locked === false ? " · 路径未固定" : "") + "</p>").join("")}
 ${(plan.merges ?? []).map((item) => "<p>合并　" + title(item.from) + " → " + title(item.to) + "</p>").join("")}
 ${(plan.splits ?? []).map((item) => "<p>拆分　" + title(item.from) + " → " + title(item.to) + " · " + item.claims.length + " 条主张</p>").join("")}
 ${plan.moves.map((move) => `<div>移动 ${title(move.id)}　${cite(move.evidence)}</div>`).join("")}
 ${plan.claims.map((item) => `<div class="change">${item.compares ? "<blockquote>原依据　" + escape(item.compares.quote) + "</blockquote>" : ""}<strong>${title(item.node)} · ${item.facet ?? kinds[item.kind]}</strong>　<small>${kinds[item.kind]}　${escape(item.scope)}</small><p>${escape(item.text)}</p>${cites(item)}</div>`).join("")}
 ${plan.links.map((link) => `<div class="change"><strong>${title(link.from)}　${relations[link.type]} → ${title(link.to)}</strong><p>${escape(link.reason)}</p>${cite(link.evidence)}</div>`).join("")}
 <details><summary>完整变更数据</summary><pre>${escape(JSON.stringify(plan, null, 2))}</pre></details>`;
}
function historyPage() {
  const matches = ({ event }) => {
    if (!filterHistory || !event.plan) return true;
    const { plan, paths } = event;
    return (
      paths.some((item) => item.id === focus) ||
      [
        ...plan.claims,
        ...plan.links,
        ...plan.edits,
        ...(plan.merges ?? []),
        ...(plan.splits ?? []),
      ].some((item) => [item.node, item.id, item.to, item.from].includes(focus))
    );
  };
  return (
    heading(
      filterHistory ? selected().title + " 的演化" : "演化记录",
      button("tab", "回到知识脉络", 0),
    ) +
    `<section class="history">${
      data.history
        .slice(1)
        .reverse()
        .filter(matches)
        .map(
          ({ rev, created, event }, index) =>
            `<details class="card" ${index ? "" : "open"}><summary>v${rev}　${escape(event.plan?.reason ?? "版本恢复")}　<small>${escape(new Date(created).toLocaleString())}</small></summary>${changes(event)}${rev < data.base && (!demo() || rev > 0) ? button("restore", "整库恢复至此版本", rev) : ""}</details>`,
        )
        .join("") || "暂无变更"
    }</section>`
  );
}
function review(result) {
  if (result.message) return notice(result.message);
  if (result.status !== "pending") return notice("这项提案已经处理过了");
  proposal = result;
  if (!data.reviews.some((item) => item.token === result.token))
    data.reviews.push(result);
  popup(
    `<small>${demo() ? "示例库" : "当前库"} · 尚未写入知识脉络</small><h2>确认变化</h2>${result.warnings?.length ? "<p>" + escape(result.warnings.join("、")) + "</p>" : ""}${result.candidates?.length ? "<details><summary>对照过的已有知识</summary>" + result.candidates.map((item) => "<p>" + escape(item) + "</p>").join("") + "</details>" : ""}${changes(result)}${result.affected?.length ? "<h3>路径变化涉及的关联</h3>" + result.affected.map((link) => "<p>" + escape(find(link.from).title) + " → " + escape(find(link.to).title) + " · " + escape(link.reason) + "</p>").join("") : ""}<p>应用后可在演化记录恢复整版，保留原文。</p><footer>${button("cancel", "暂不应用")}${demo() ? "" : button("reject", "拒绝并说明")}${button("apply", "确认写入", "", "primary")}</footer>`,
  );
}
async function askModel(action, value) {
  const scope =
    action === "discuss"
      ? "文章全文、相关知识、问题及最近四轮对话"
      : action === "synthesize"
        ? "当前概念、相关主张和证据"
        : (action === "grow" ? "文章全文、" : "") +
          "相关知识、整理反馈及已配置的向量检索数据";
  if (
    !data.ai ||
    !confirm(`允许 ${data.ai} 处理${scope}？模型服务可能将内容发送到本机之外。`)
  )
    return;
  popup(
    '<h2>正在对照原文与知识脉络…</h2><progress></progress><p id="stage">准备资料</p><small>模型处理可能需要几分钟。请保留此页，完成后还需你确认写入。</small>',
  );
  const stage = get("#stage"),
    start = Date.now();
  const timer = setInterval(async () => {
    try {
      const status = await api("progress");
      stage.textContent =
        (status.stage || "正在处理") +
        " · " +
        Math.floor((Date.now() - start) / 1000) +
        " 秒";
    } catch {
      stage.textContent = "暂时无法读取进度";
    }
  }, 1600);
  try {
    return await api(action, value, true);
  } finally {
    clearInterval(timer);
    dialog.close();
  }
}
async function handle(act, key) {
  switch (act) {
    case "add":
      popup(
        `<h2>收录原文</h2><input id="origin" placeholder="来源名称或笔记标题"><textarea id="body" rows="10" placeholder="粘贴 Markdown 或纯文本"></textarea>${button("capture", "保存并开始阅读", "", "primary")}`,
      );
      return;
    case "capture": {
      const result = await note(
        get("#origin").value.trim(),
        get("#body").value,
      );
      const prior = focus;
      await openLibrary();
      source = result.id;
      if (find(prior)) focus = prior;
      resetReading();
      tab = 1;
      dialog.close();
      break;
    }
    case "export": {
      if (
        !confirm(
          "将本库全部原文、知识页和变更记录导出到本机？解压后用 Obsidian 打开，请妥善保管。",
        )
      )
        return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await api("export"));
      link.download = "personal-wiki-v" + data.base + ".zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      return;
    }
    case "search":
      popup(
        `<h2>搜索与提问</h2><input id="keywords" placeholder="知识点、别名或问题"><div class="actions">${button("lookup", "本地查找")}${data.ai ? button("answer", "用 " + data.ai + " 回答") : ""}</div><div id="results"></div>`,
      );
      return;
    case "lookup":
    case "answer": {
      const query = get("#keywords").value.trim();
      if (!query) {
        get("#results").textContent = "请填写问题";
        return;
      }
      if (act === "answer") {
        if (
          !confirm(
            "允许 " +
              data.ai +
              " 处理问题、相关知识和原文摘录？内容可能发送到本机以外。",
          )
        )
          return;
        get("#results").textContent = "正在核对原文…";
        const result = await api("answer", query, true);
        get("#results").innerHTML =
          `<p>${escape(result.answer)}</p>${result.citations.map((item) => cite(item, item.key)).join(" ")}`;
        return;
      }
      const result = await api("ask", query);
      const ids = new Set([
        ...result.results.map((item) => item.node.id),
        ...result.ranked.map((item) => item.id),
      ]);
      get("#results").innerHTML =
        `<h3>相关知识</h3>${[...ids].map(chip).join(" ") || "暂无匹配"}<h3>原文</h3>${
          result.excerpts
            .slice(0, 25)
            .map(
              (item) => "<p>" + escape(item.quote) + " " + cite(item) + "</p>",
            )
            .join("") || "暂无匹配"
        }`;
      return;
    }
    case "resume": {
      const item = data.reviews.find((entry) => entry.token === key);
      return review(await api("preview", item.plan));
    }
    case "review": {
      data = await api("load");
      if (!find(focus)) focus = data.state.nodes[0]?.id;
      render();
      const issues = await api("inspect");
      popup(
        `<h2>待核对</h2><h3>可继续的提案</h3>${
          data.reviews
            .filter((item) => item.plan.base === data.base)
            .map((item) =>
              button("resume", item.plan.reason, item.token, "question"),
            )
            .join("") || "暂无"
        }<h3>未验证的决策</h3>${data.unverified.map(chip).join(" ") || "暂无"}<h3>冲突与待验证问题</h3>${data.attention.map((item) => "<p>" + chip(item.node) + " " + escape(item.text) + " " + cite(item.evidence) + "</p>").join("") || "暂无"}<h3>建议回看</h3>${issues.map((item) => "<p>" + chip(item.id) + " " + escape(item.message) + (item.to ? chip(item.to) : "") + "</p>").join("") || "暂无"}`,
      );
      return;
    }
    case "tab":
      filterHistory = false;
      tab = Number(key);
      break;
    case "focus":
      dialog.close();
      if (focus !== key) resetReading();
      focus = key;
      tab = 0;
      break;
    case "reset":
      if (
        !demo() ||
        !confirm("把示例脉络恢复到第一次阅读前？原文和历史记录将保留。")
      )
        return;
      await api("restore", { rev: 1, base: data.base });
      return openLibrary();
    case "cite": {
      const [id, number] = key.split(":");
      const html = `<small>原文 v${doc(id).version} · 第 ${Number(number)} 行</small><h2>${escape(doc(id).origin)}</h2>${paragraphs(id, Number(number))}`;
      if (dialog.open) {
        const target =
          get("#detail .citation") ?? document.createElement("section");
        target.className = "citation";
        target.innerHTML = html;
        get("#detail").prepend(target);
      } else popup(html);
      get("#detail .chosen")?.scrollIntoView({ block: "center" });
      return;
    }
    case "compare":
      if (focus !== key) {
        focus = key;
        conversation = [];
      }
      break;
    case "line":
      line = Number(key);
      get(".reading .chosen")?.classList.remove("chosen");
      get('.reading [data-key="' + line + '"]').classList.add("chosen");
      if (get("#support")) get("#support").textContent = "依据 L" + line;
      return;
    case "example": {
      const [question, answer, refs] = examples[Number(key)];
      const citations = refs.map((number) => ({
        key: "L" + number,
        evidence: { source, line: number, quote: raw[number - 1] },
      }));
      const old = find(Number(key) === 1 ? "n-gate" : "n-judge");
      citations.push({ key: old.title, evidence: old.evidence });
      return appendAnswer({ question, answer, citations, preset: true });
    }
    case "ask": {
      const question = get("#query").value.trim();
      if (!question) throw Error("请先输入问题");
      const result = await askModel("discuss", {
        source,
        node: focus,
        line,
        question,
        history: conversation
          .filter((item) => !item.preset)
          .slice(-4)
          .map(({ question, answer }) => ({ question, answer })),
      });
      if (result) {
        get("#query").value = "";
        if (drafts.has(draftKey())) drafts.get(draftKey()).query = "";
        appendAnswer({ ...result, question });
      }
      return;
    }
    case "synthesize":
    case "organize": {
      const result = await askModel(act, focus);
      if (result) review(result);
      return;
    }
    case "history":
      filterHistory = true;
      tab = 2;
      break;
    case "restore": {
      if (
        !confirm(
          "把当前库的全部知识脉络恢复到版本 " + key + "？原文和历史仍然保留。",
        )
      )
        return;
      await api("restore", { rev: Number(key), base: data.base });
      await openLibrary();
      return;
    }
    case "local":
      return review(await api("local", [source]));
    case "grow": {
      const result = demo()
        ? await preview(addition(source))
        : await askModel("grow", [source]);
      if (result) review(result);
      return;
    }
    case "excerpt": {
      const facet = get("#facet").value;
      const text = doc(source).body.split(/\r?\n/)[line - 1].trim();
      return review(
        await preview({
          reason: "摘录到 " + selected().title + " · " + facet,
          claims: [
            {
              node: focus,
              kind: facet === "待验证" ? "pending" : "excerpt",
              facet,
              text,
              evidence: { source, line, quote: text },
            },
          ],
        }),
      );
    }
    case "thought": {
      const text = get("#thought").value.trim();
      if (!text) return notice("请先写下自己的理解");
      if (
        !confirm(
          "保存为本库的一篇原文，并预览如何加入概念页？取消后续提案仍会保留这篇原文。",
        )
      )
        return;
      const saved = await note("我的理解 · " + selected().title, text);
      data = await api("load");
      const evidence = {
        source: saved.id,
        line: 1,
        quote: text.split(/\r?\n/)[0],
      };
      const support = [
        {
          source,
          line,
          quote: doc(source).body.split(/\r?\n/)[line - 1].trim(),
        },
      ];
      return review(
        await preview({
          reason: "补充个人理解",
          batch: [saved.id],
          claims: [
            {
              node: focus,
              kind: "judgment",
              facet: "个人理解",
              text,
              evidence,
              support,
            },
          ],
        }),
      );
    }
    case "keep": {
      const reply = conversation[Number(key)];
      const [evidence, ...support] = reply.citations.map(
        (item) => item.evidence,
      );
      return review(
        await preview({
          reason:
            (reply.preset ? "保留示例推断 · " : "保留共读推断 · ") +
            reply.question,
          claims: [
            {
              node: focus,
              text: reply.answer,
              kind: "inference",
              evidence,
              support,
            },
          ],
        }),
      );
    }
    case "cancel":
      return dialog.close();
    case "reject": {
      const reason = prompt("拒绝这份提案的原因");
      if (reason?.trim()) {
        await api("reject", { token: proposal.token, reason });
        data.reviews = data.reviews.filter(
          (item) => item.token !== proposal.token,
        );
        dialog.close();
        notice("已拒绝，原文保留");
      }
      return;
    }
    case "apply": {
      await api("apply", proposal.token);
      if (proposal.plan.claims.some((item) => item.facet === "个人理解"))
        drafts.delete(draftKey());
      dialog.close();
      data = await api("load");
      const requested =
        proposal.plan.claims[0]?.node ??
        proposal.plan.nodes[0]?.id ??
        proposal.plan.moves[0]?.id ??
        focus;
      const next =
        find(requested)?.id ??
        data.state.redirects?.[requested] ??
        data.state.nodes[0]?.id;
      if (next !== focus) resetReading();
      focus = next;
      tab = 0;
      notice("已写入版本 " + data.base);
      break;
    }
  }
  render();
}
library.onchange = () => run(openLibrary);
view.onchange = (event) => {
  if (event.target.id === "jump") {
    focus = event.target.value;
    resetReading();
  } else if (event.target.id === "source") {
    source = event.target.value;
    resetReading();
  } else return;
  render();
};
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-act]");
  if (target) run(() => handle(target.dataset.act, target.dataset.key));
});
document.addEventListener("keydown", (event) => {
  if (
    event.target.matches("g[data-act]") &&
    ["Enter", " "].includes(event.key)
  ) {
    event.preventDefault();
    run(() => handle("focus", event.target.dataset.key));
  }
});
run(openLibrary);
