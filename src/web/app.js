import { diagram, relations } from "./network.js";
let center;
const get = (selector) => document.querySelector(selector);
const panel = get("article"),
  dialog = get("dialog"),
  modal = get("#modal");
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) => "&#" + char.charCodeAt(0) + ";",
  );
const button = (action, label, key = "", style = "") =>
  '<button data-action="' +
  action +
  '" data-key="' +
  escape(key) +
  '" class="' +
  style +
  '">' +
  escape(label) +
  "</button>";
const row = (action, title, detail, key) =>
  '<button class="row" data-action="' +
  action +
  '" data-key="' +
  escape(key) +
  '">' +
  escape(title) +
  "<small>" +
  escape(detail) +
  "</small></button>";
const heading = (title) =>
  "<small>" +
  escape(space) +
  "　 /　 v" +
  data.base +
  "</small><h1>" +
  escape(title) +
  "</h1>";
const empty = "<p>这里暂时没有记录。</p>";
const pages = [
  "知识首页",
  "关联图谱",
  "原文库",
  "整理与审阅",
  "历史版本",
  "记录实践",
];
let space = localStorage.activeVault || "个人知识库",
  data,
  page = 0,
  selected = "",
  timer;
const spaces = new Set(JSON.parse(localStorage.vaults || '["个人知识库"]'));
function notice(text) {
  const output = get("output");
  output.hidden = false;
  output.textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => (output.hidden = true), 4200);
}
function popup(title, html) {
  modal.innerHTML = "<h2>" + escape(title) + "</h2>" + html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
async function api(action, value, confirmed = false) {
  const current = space;
  const response = await fetch("/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(confirmed ? { "X-Wiki-AI": "confirmed" } : {}),
    },
    body: JSON.stringify({ space, action, value }),
  });
  const result = await response.json();
  if (current !== space) throw Error("已切换知识库");
  if (result.error) throw Error(result.error);
  return result;
}
const node = (id) =>
  data.state.nodes.find(
    (item) => item.id === (data.state.redirects?.[id] || id),
  );
const title = (id) => node(id)?.title || "顶层";
const children = (id) => data.state.nodes.filter((item) => item.parent === id);
function path(id) {
  const item = node(id);
  return item
    ? (item.parent ? path(item.parent) + " / " : "") + item.title
    : "";
}
const cite = (ev) =>
  button(
    "source",
    "原文 v" +
      data.sources.find((source) => source.id === ev.source)?.version +
      " · L" +
      ev.line,
    ev.source + ":" + ev.line,
    "citation",
  );
const tree = (id) =>
  children(id)
    .map(
      (item) =>
        button(
          "node",
          (children(item.id).length ? "⌄  " : "·  ") + item.title,
          item.id,
          item.id === selected ? "active" : "",
        ) +
        "<div>" +
        tree(item.id) +
        "</div>",
    )
    .join("");
const nodes = (items) =>
  items
    .map((item) => row("node", item.title, path(item.id), item.id))
    .join("") || empty;
const options = (items) =>
  items
    .map(
      (item) =>
        '<option value="' +
        item.id +
        '">' +
        escape(path(item.id)) +
        "</option>",
    )
    .join("");
const sourceById = (id) => data.sources.find((item) => item.id === id);
const revisionLabels = {
  disputes: "与旧证据冲突",
  replaces: "修订旧结论",
  confirms: "补充验证",
};
const kindLabels = {
  category: "分类",
  topic: "知识点",
  decision: "决策",
  project: "项目",
  requirement: "需求",
  result: "验证结果",
  reflection: "复盘",
  excerpt: "摘录",
  fact: "事实",
  pending: "待核实",
  conflict: "冲突",
  inference: "推断",
  judgment: "个人判断",
};
function claimCard(item) {
  const past =
    item.facet !== "综合理解" &&
    data.state.claims.some(
      (other) =>
        other.node === item.node &&
        other.revision === "replaces" &&
        other.compares?.source === item.evidence.source &&
        other.compares.line === item.evidence.line &&
        other.compares.quote === item.evidence.quote,
    );
  return (
    '<section class="claim"><small>' +
    escape(
      [
        item.date,
        item.facet,
        past ? "已被替代" : kindLabels[item.kind],
        item.scope,
        revisionLabels[item.revision],
      ]
        .filter(Boolean)
        .join(" · "),
    ) +
    "</small><div>" +
    escape(item.text) +
    cite(item.evidence) +
    (item.support ?? []).map(cite).join("") +
    "</div>" +
    (item.compares
      ? "<blockquote>对照　" +
        escape(item.compares.quote) +
        cite(item.compares) +
        "</blockquote>"
      : "") +
    "</section>"
  );
}
function inbox() {
  const list = data.queue.map(sourceById);
  return (
    '<section class="inbox"><small>知识整理　 /　 ' +
    list.length +
    " 份待处理</small><h2>" +
    (list.length ? "从笔记提取知识" : "收录原文，逐步建立知识体系") +
    "</h2><p>按内容归类，复用已有概念。先核对依据，再应用到知识树。</p>" +
    button("collect", "收录笔记", "", "primary") +
    button("paste", "粘贴原文") +
    (window.showDirectoryPicker
      ? button("watch", watching ? "停止同步" : "连接本地文件夹")
      : "") +
    (watching
      ? button(
          "autoBranch",
          watching.branch ? "关闭新分支自动写入" : "允许自动写入全新分支",
        )
      : "") +
    (watching && data.ai
      ? button(
          "automation",
          watching.auto ? "关闭自动整理" : "开启本次 " + data.ai + " 自动整理",
        )
      : "") +
    (list.length
      ? '<div class="batch">' +
        list
          .map(
            (source, index) =>
              '<label><input class="pickSource" type="checkbox" ' +
              (index < 6 ? "checked" : "") +
              ' value="' +
              source.id +
              '"> ' +
              escape(source.origin) +
              " <small>v" +
              source.version +
              "</small></label>",
          )
          .join("") +
        "</div>" +
        button("local", "本地提取并预览", "", "primary") +
        (data.ai
          ? button("grow", "用 " + data.ai + " 深度整理")
          : "<p>外部模型已禁用</p>")
      : "") +
    '<p id="syncStatus">' +
    escape(syncStatus) +
    "</p><small>每批最多 6 篇 · 收录仅在本机完成，使用模型前单独确认</small></section>"
  );
}
async function load() {
  data = await api("load");
  spaces.add(space);
  localStorage.vaults = JSON.stringify([...spaces]);
  localStorage.activeVault = space;
  get("#space").innerHTML = [...spaces]
    .map(
      (name) =>
        "<option " +
        (name === space ? "selected" : "") +
        ">" +
        escape(name) +
        "</option>",
    )
    .join("");
  render();
}
function render() {
  get("nav").innerHTML = pages
    .map((name, index) =>
      button(
        "page",
        ["▤", "◎", "▱", "◇", "◷", "＋"][index] +
          "　" +
          name +
          (index === 3 && data.reviews.length
            ? " · " + data.reviews.length
            : ""),
        index,
        page === index ? "active" : "",
      ),
    )
    .join("");
  get("#tree").innerHTML = tree(null);
  const state = data.state;
  const entry = node(selected);
  if (entry) {
    const decision = entry.decision;
    panel.innerHTML =
      heading(path(entry.id)) +
      '<span class="tag">' +
      escape(kindLabels[entry.kind] || entry.kind) +
      (entry.provisional ? " · 暂定" : "") +
      "</span> " +
      cite(entry.evidence) +
      (entry.date ? "<small>事件日期 " + escape(entry.date) + "</small>" : "") +
      button("studio", "探索知识脉络", entry.id, "primary") +
      button("edit", "调整分类", entry.id) +
      button("relate", "添加关联", entry.id) +
      button("page", "查看图谱", 1) +
      (data.ai ? button("organize", "整理此分支", entry.id) : "") +
      (entry.decision ? button("follow", "追加验证", entry.id) : "") +
      (decision
        ? "<h3>当时的决策</h3>" +
          escape(decision.constraints) +
          " → " +
          escape(decision.choice) +
          decision.alternatives
            .map(
              (item) =>
                "<p>" +
                escape(item.option) +
                " · 未选理由 " +
                escape(item.reason || "未知") +
                "</p>",
            )
            .join("") +
          "<p>预期 " +
          escape(decision.expected || "未知") +
          "</p><p>验证方式 " +
          escape(decision.verify || "未知") +
          "</p>"
        : "") +
      (children(entry.id).length
        ? "<h3>子页面</h3>" + nodes(children(entry.id))
        : "") +
      "<h3>知识与证据</h3>" +
      state.claims
        .filter((item) => item.node === entry.id)
        .map(
          (item) =>
            claimCard(item) +
            (!entry.decision
              ? button(
                  "compare",
                  "追加核对结果",
                  String(state.claims.indexOf(item)),
                )
              : ""),
        )
        .join("") +
      "<h3>关联与依据</h3>" +
      (state.links
        .filter((link) => [link.from, link.to].includes(entry.id))
        .map(
          (link) =>
            row(
              "node",
              title(link.from) + " → " + title(link.to),
              relations[link.type] + " · " + link.reason,
              link.from === entry.id ? link.to : link.from,
            ) + cite(link.evidence),
        )
        .join("") || empty);
    return;
  }
  panel.innerHTML = heading(pages[page]);
  if (page === 0) {
    panel.innerHTML +=
      "<p>" +
      state.nodes.length +
      " 个节点　 /　 " +
      state.links.length +
      " 条关联　 /　 " +
      data.sources.length +
      " 份原文</p>" +
      button("studio", "探索当前库的知识脉络 →", "", "primary") +
      demoPanel() +
      inbox() +
      (state.nodes.length
        ? "<h3>主题目录</h3>" +
          nodes(children(null)) +
          "<h3>最近收录</h3>" +
          nodes(state.nodes.slice(-6).reverse())
        : "") +
      button("page", "记录一段实践", 5);
  }
  if (page === 1) graph();
  if (page === 2)
    panel.innerHTML +=
      data.sources
        .slice()
        .reverse()
        .map((item) =>
          row(
            "source",
            item.origin,
            "v" + item.version + " · " + item.created.slice(0, 10),
            item.id,
          ),
        )
        .join("") || empty;
  if (page === 3)
    panel.innerHTML +=
      button("inspect", "检查重叠与冲突") +
      button("json", "编辑提案") +
      (data.ai ? button("organize", data.ai + " 整理") : "") +
      '<div id="issues"></div><h3>待审阅</h3>' +
      (data.reviews
        .map((item) =>
          row(
            "pending",
            item.plan.reason,
            item.plan.base === data.base ? "查看差异" : "已过期 · 需重新核对",
            item.token,
          ),
        )
        .join("") || empty) +
      "<h3>未验证决策</h3>" +
      nodes(data.unverified.map(node)) +
      "<h3>待核对主张</h3>" +
      (data.attention
        .map((item) => row("node", title(item.node), item.text, item.node))
        .join("") || empty);
  if (page === 4)
    panel.innerHTML +=
      "<h3>事件时间线</h3>" +
      (state.nodes
        .filter((item) => item.date)
        .sort((left, right) => right.date.localeCompare(left.date))
        .map((item) =>
          row(
            "node",
            item.date + " · " + item.title,
            kindLabels[item.kind],
            item.id,
          ),
        )
        .join("") || empty) +
      "<h3>提交记录</h3>" +
      data.history
        .slice()
        .reverse()
        .map(
          (item) =>
            "<h3>v" +
            item.rev +
            "　" +
            escape(
              item.event.plan?.reason ??
                (item.rev ? "恢复版本 " + item.event.restore : "初始化"),
            ) +
            "</h3><small>" +
            escape(item.created) +
            "</small>" +
            (item.rev < data.base
              ? button("restore", "恢复到这里", item.rev)
              : "") +
            "<details><summary>查看记录</summary><pre>" +
            escape(JSON.stringify(item.event, null, 2)) +
            "</pre></details>",
        )
        .join("");
  if (page === 5)
    panel.innerHTML +=
      '<input id="title" placeholder="标题"><select id="kind">' +
      ["topic", "project", "requirement", "decision", "result", "reflection"]
        .map(
          (kind, index) =>
            '<option value="' +
            kind +
            '">' +
            ["知识点", "项目", "需求", "决策", "验证结果", "经验复盘"][index] +
            "</option>",
        )
        .join("") +
      '</select><select id="parent"><option value="">顶层</option>' +
      options(state.nodes) +
      '</select><input type="date" id="date"><textarea id="body" placeholder="背景、经过、观察或反思"></textarea><div id="requirement" hidden><input id="goal" placeholder="业务目标"><input id="success" placeholder="成功标准"><input id="limits" placeholder="约束条件"></div><div id="decision" hidden><input id="choice" placeholder="当时的选择"><input id="option" placeholder="备选方案"><input id="reason" placeholder="未选原因，留空表示未知"><input id="expected" placeholder="预期结果"></div>' +
      '<label>关联技术（可选）<select id="technology"><option value="">暂不关联</option>' +
      options(state.nodes) +
      '</select></label><input id="technicalReason" placeholder="为什么使用或关联这项技术">' +
      button("save", "预览记录", "", "primary");
  if (page === 5)
    get("#decision").insertAdjacentHTML(
      "beforeend",
      '<input id="verify" placeholder="如何验证，什么情况会推翻判断"><textarea id="more" placeholder="其他备选，每行一个。用 | 分隔方案与未选理由，可留空理由"></textarea>',
    );
}
function graph() {
  const list = data.state.nodes;
  if (!list.length) {
    panel.innerHTML += empty;
    return;
  }
  const id = node(center)?.id ?? list[0].id;
  panel.innerHTML += `<p>${list.length > 18 ? "聚焦当前分支，选择节点切换。" : "沿层级浏览，在图下查看关联依据。"}</p><select id="center">${options(list)}</select> <button data-action="node" data-key="${id}">查看概念页</button><div class="graph">${diagram(data.state, id, escape, "center")}</div>`;
  get("#center").value = id;
  get("#center").onchange = (event) => handle("center", event.target.value);
}
function draft(reason) {
  return { workspace: data.workspace, base: data.base, reason };
}
function json(plan) {
  popup(
    "编辑提案",
    '<textarea id="json">' +
      escape(JSON.stringify(plan, null, 2)) +
      "</textarea>" +
      button("check", "检查变更", "", "primary"),
  );
}
async function preview(result) {
  await load();
  if (!result.plan) {
    dialog.close();
    notice(result.message);
    return;
  }
  const { plan, token } = result;
  const label = (id) =>
    plan.nodes.find((item) => item.id === id)?.title || title(id);
  popup(
    "变更预览",
    "<p>" +
      escape(plan.reason) +
      "</p><p>新增 " +
      plan.nodes.length +
      " 个节点 · " +
      plan.links.length +
      " 条关联 · " +
      plan.claims.length +
      " 条主张</p>" +
      (result.found?.themes?.length
        ? "<h3>识别的知识点</h3>" +
          result.found.themes
            .map(
              (item) =>
                "<p><b>" +
                escape(item.name) +
                "</b>　" +
                escape(item.summary) +
                "</p>",
            )
            .join("")
        : "") +
      (result.candidates?.length
        ? "<details><summary>已对照的旧知识</summary>" +
          result.candidates
            .map((item) => "<p>" + escape(item) + "</p>")
            .join("") +
          "</details>"
        : "") +
      (result.paths.length ? "<h3>目录变化</h3>" : "") +
      result.paths
        .map(
          (item) =>
            "<div>" +
            escape(item.from || "新增") +
            " → " +
            escape(item.to) +
            "</div>",
        )
        .join("") +
      (plan.claims.length
        ? "<h3>主张与依据</h3>" +
          plan.claims
            .slice(0, 24)
            .map(
              (item) =>
                "<b>" +
                escape(label(item.node)) +
                "</b>" +
                claimCard(item) +
                "<blockquote>" +
                escape(item.evidence.quote) +
                "</blockquote>",
            )
            .join("")
        : "") +
      (plan.links.length
        ? "<h3>跨主题关联</h3>" +
          plan.links
            .slice(0, 24)
            .map(
              (item) =>
                "<p>" +
                escape(
                  label(item.from) +
                    " → " +
                    label(item.to) +
                    " · " +
                    relations[item.type],
                ) +
                "<br>" +
                escape(item.reason) +
                cite(item.evidence) +
                "</p>",
            )
            .join("")
        : "") +
      (result.warnings?.length
        ? "<p>需核对　" + escape(result.warnings.join("、")) + "</p>"
        : "") +
      "<details " +
      (plan.merges?.length ||
      plan.splits?.length ||
      plan.edits.length ||
      plan.nodes.some((item) => item.decision)
        ? "open"
        : "") +
      "><summary>操作、证据与受影响关系</summary><pre>" +
      escape(JSON.stringify({ plan, affected: result.affected }, null, 2)) +
      "</pre></details>" +
      (result.status === "pending"
        ? button("apply", "确认应用", token, "primary") +
          button("reject", "拒绝", token)
        : "<p>已处理 " + escape(result.note) + "</p>") +
      button("revise", "修改提案", token),
  );
  dialog.plan = plan;
}
const demoNotes = [
  ["首次实验.md", "相机使用间隔拍摄。\n相机支持断网缓存。"],
  ["模块划分.md", "相机下设拍摄模式。间隔拍摄与连拍都归入拍摄模式。"],
  ["巡检记录.md", "巡检终端使用间隔拍摄。\n相机不支持断网缓存。"],
];
function demoPanel() {
  if (!space.startsWith("演示 · "))
    return data.sources.length
      ? button("demo", "打开离线演示")
      : "<h3>试一试知识如何生长</h3><p>用三篇虚构笔记体验自动分类、插层和冲突核对。独立演示库不会修改当前库。</p>" +
          button("demo", "打开离线演示");
  const index = demoNotes.findIndex(
    ([origin]) =>
      !data.state.processed?.includes(
        data.sources.find((item) => item.origin === origin)?.id,
      ),
  );
  if (index === -1)
    return (
      "<h3>三篇笔记已整理</h3><p>打开“相机”核对相反表述，到关联图查看巡检终端与间隔拍摄的联系。</p>" +
      button("page", "查看关联图", 1)
    );
  return (
    "<h3>离线演示 · 第 " +
    (index + 1) +
    " / 3 篇</h3><blockquote>" +
    escape(demoNotes[index][1]) +
    "</blockquote>" +
    button(
      "demoStep",
      ["生成短路径", "在原路径中插入分类", "查找跨主题关联与冲突"][index],
      index,
    )
  );
}
async function handle(action, key) {
  if (action === "center") {
    center = key;
    render();
    return;
  }
  if (action === "page" && key === "1") center = selected;
  if (action === "studio") {
    sessionStorage.wikiTarget = JSON.stringify({
      space,
      source: key.startsWith("s-") ? key : undefined,
      focus: key.startsWith("n-") ? key : undefined,
    });
    if (watching) {
      const opened = window.open("/studio.html", "_blank");
      sessionStorage.removeItem("wikiTarget");
      if (!opened) notice("请允许打开新标签页，或停止同步再进入");
    } else location.assign("/studio.html");
    return;
  }
  if (action === "demo") {
    stopWatch();
    space = "演示 · " + crypto.randomUUID().slice(0, 8);
    await load();
  }
  if (action === "demoStep") {
    const [path, body] = demoNotes[Number(key)];
    const { ids } = await api("collect", [{ path, body }]);
    await preview(await api("local", ids));
  }
  if (action === "compare") {
    const item = data.state.claims[Number(key)];
    popup(
      "追加核对结果",
      "<blockquote>" +
        escape(item.text) +
        '</blockquote><select id="relation"><option value="disputes">相反证据，保留双方</option><option value="confirms">验证原判断</option><option value="replaces">新结论替代原判断</option></select><input id="scope" placeholder="适用版本或场景"><input type="date" id="observed"><textarea id="observation" placeholder="新观察、依据与局限"></textarea>' +
        button("recordCheck", "预览核对结果", key, "primary"),
    );
  }
  if (action === "recordCheck") {
    const item = data.state.claims[Number(key)];
    const text = get("#observation").value.trim().replace(/\s+/g, " ");
    const scope = get("#scope").value.trim();
    const revision = get("#relation").value;
    if (!scope || !text) throw Error("请写明适用范围与新证据");
    const quote = scope + " · " + text;
    const result = await api("note", {
      title: "核对 · " + title(item.node),
      body: quote,
    });
    await preview(
      await api("preview", {
        ...draft(revisionLabels[revision] + " · " + title(item.node)),
        batch: [result.id],
        claims: [
          {
            node: item.node,
            kind: revision === "disputes" ? "conflict" : "judgment",
            text,
            scope,
            date: get("#observed").value || undefined,
            revision,
            compares: item.evidence,
            evidence: { source: result.id, line: 1, quote },
          },
        ],
      }),
    );
  }
  if (action === "follow") {
    page = 5;
    selected = "";
    render();
    get("#parent").value = key;
    get("#kind").value = "result";
    get("#title").focus();
  }
  if (action === "watch") return watch();
  if (action === "autoBranch" && watching) {
    if (
      !watching.branch &&
      !confirm(
        "仅在本次文件夹连接中，将新笔记里独立的暂定分类和知识点自动写入。涉及既有节点、工作决策、推断或冲突的提案仍需审阅。已授权的模型也可能归类错误，可用历史版本恢复。继续？",
      )
    )
      return;
    watching.branch = !watching.branch;
    render();
    return;
  }
  if (action === "automation" && watching) {
    if (
      !watching.auto &&
      !confirm(
        "仅本次连接启用。之后新增或修改的笔记全文和同库相关证据会自动交给 " +
          data.ai +
          " 处理，可能发送到外部并消耗额度。每轮最多 6 篇，开启新分支自动写入时，符合条件的全新分类和知识点会自动落库。停止后已发出的请求无法撤回。确认授权？",
      )
    )
      return;
    watching.auto = !watching.auto;
    render();
  }
  if (action === "paste")
    return popup(
      "收录原文",
      '<input id="origin" placeholder="来源名（相同名称保存新版本）"><textarea id="text" placeholder="粘贴笔记、技术资料或项目经历"></textarea>' +
        button("archive", "加入待整理", "", "primary"),
    );
  if (action === "archive") {
    await api("note", {
      title: get("#origin").value.trim(),
      body: get("#text").value,
    });
    dialog.close();
    page = 0;
    selected = "";
    await load();
  }
  if (action === "collect") {
    collectOnly = true;
    get("#files").click();
  }
  if (action === "pick") {
    collectOnly = false;
    get("#files").click();
  }
  if (action === "local") {
    const ids = [...document.querySelectorAll(".pickSource:checked")].map(
      (input) => input.value,
    );
    if (!ids.length || ids.length > 6) throw Error("请选择 1 至 6 篇");
    return preview(await api("local", ids));
  }
  if (action === "page" || action === "node") {
    dialog.close();
    selected = action === "node" ? key : "";
    page = action === "page" ? Number(key) : -1;
    render();
    window.scrollTo(0, 0);
  }
  if (action === "source") {
    const [source, line] = key.split(":");
    const item = data.sources.find((item) => item.id === source);
    popup(
      item.origin,
      "<p>v" +
        item.version +
        " · " +
        escape(item.created) +
        "</p>" +
        button("studio", "协同阅读", source, "primary") +
        (data.ai ? button("extract", data.ai + " 提取", source) : "") +
        "<pre>" +
        item.body
          .split("\n")
          .map(
            (text, index) =>
              "<span " +
              (index + 1 === Number(line) ? 'id="hit" class="tag"' : "") +
              ">" +
              (index + 1) +
              "　" +
              escape(text) +
              "</span>",
          )
          .join("\n") +
        "</pre>",
    );
    get("#hit")?.scrollIntoView({ block: "center" });
  }
  if (action === "pending") {
    const plan = data.reviews.find((item) => item.token === key).plan;
    if (plan.base !== data.base) {
      const ids = plan.batch?.filter((id) => data.queue.includes(id)) ?? [];
      popup(
        "提案已过期",
        "<p>知识库已更新。请依据现有知识重新计算，或重新发起原操作。</p>" +
          (ids.length
            ? button("recompute", "按当前版本重新整理", JSON.stringify(ids))
            : "") +
          button("reject", "关闭旧提案", key) +
          "<details><summary>原提案</summary><pre>" +
          escape(JSON.stringify(plan, null, 2)) +
          "</pre></details>",
      );
    } else await preview(await api("preview", plan));
  }
  if (action === "recompute") {
    const ids = JSON.parse(key);
    dialog.close();
    selected = "";
    page = 0;
    await load();
    for (const input of document.querySelectorAll(".pickSource"))
      input.checked = ids.includes(input.value);
    notice("已选中仍待处理的材料，请选择提取方式");
  }
  if (action === "json") json(draft("手动整理"));
  if (action === "revise") json(dialog.plan);
  if (action === "check")
    await preview(await api("preview", JSON.parse(get("#json").value)));
  if (action === "apply" || action === "reject" || action === "restore") {
    if (
      action === "restore" &&
      !confirm("将整个知识图恢复到 v" + key + "，保留历史及原文？")
    )
      return;
    const reason = action === "reject" ? prompt("拒绝原因") : null;
    if (action === "reject" && !reason) return;
    await api(
      action,
      action === "restore"
        ? { rev: Number(key), base: data.base }
        : reason
          ? { token: key, reason }
          : key,
    );
    dialog.close();
    page = 0;
    selected = "";
    await load();
    notice("已更新");
  }
  if (action === "inspect") {
    const issues = await api("inspect");
    get("#issues").innerHTML =
      issues
        .map((item) =>
          row(
            "node",
            title(item.id) + (item.to ? " / " + title(item.to) : ""),
            item.message,
            item.id,
          ),
        )
        .join("") || "<p>未检测到明显问题</p>";
  }
  if (["grow", "organize", "extract", "answer"].includes(action)) {
    const value =
      action === "grow"
        ? [...document.querySelectorAll(".pickSource:checked")].map(
            (input) => input.value,
          )
        : key;
    if (Array.isArray(value) && (!value.length || value.length > 6))
      throw Error("请选择 1 至 6 篇");
    if (
      !confirm(
        "将所选原文或问题、同库检索出的相关记录和证据交给 " +
          data.ai +
          "，可能发送给外部模型。仅处理获准资料，确认继续？",
      )
    )
      return;
    popup(
      "正在分析",
      '<p id="stage">准备资料，可能需要几分钟…</p><progress></progress>',
    );
    const stage = get("#stage"),
      started = Date.now(),
      activeSpace = space;
    const progress = setInterval(async () => {
      if (space !== activeSpace || !stage.isConnected) return;
      const status = await api("progress").catch(() => null);
      if (status?.stage)
        stage.textContent =
          status.stage +
          " · " +
          Math.round((Date.now() - started) / 1000) +
          " 秒";
    }, 2500);
    try {
      const result = await api(action, value, true);
      if (action === "answer") {
        dialog.response = result;
        popup(
          "回答",
          "<pre>" +
            escape(result.answer) +
            "</pre>" +
            result.citations
              .map(
                (item) =>
                  "<p>" +
                  escape(item.key + " · " + item.quote) +
                  cite(item) +
                  "</p>",
              )
              .join("") +
            (result.citations.length && data.state.nodes.length
              ? '<h3>作为推断保存到</h3><select id="destination">' +
                options(data.state.nodes) +
                "</select>" +
                button("remember", "预览写回")
              : ""),
        );
      } else await preview(result);
    } finally {
      clearInterval(progress);
    }
  }
  if (action === "remember") {
    const { answer, citations } = dialog.response;
    const evidence = citations.map(({ key, ...item }) => item);
    await preview(
      await api("preview", {
        ...draft("保存问答推断"),
        claims: [
          {
            node: get("#destination").value,
            kind: "inference",
            text: answer,
            evidence: evidence[0],
            support: evidence.slice(1),
          },
        ],
      }),
    );
  }
  if (action === "edit" || action === "relate") {
    const item = node(key);
    popup(
      action === "edit" ? "调整分类" : "添加关联",
      (action === "edit"
        ? '<input id="rename" value="' +
          escape(item.title) +
          '"><input id="aliases" placeholder="别名，用逗号分隔" value="' +
          escape(item.aliases.join("，")) +
          '"><label><input type="checkbox" id="locked" ' +
          (item.locked ? "checked" : "") +
          ">固定这条路径</label>"
        : '<select id="linkType">' +
          Object.entries(relations)
            .map(
              ([type, name]) =>
                '<option value="' + type + '">' + name + "</option>",
            )
            .join("") +
          '</select><input id="why" placeholder="关联理由和依据">') +
        '<select id="target">' +
        (action === "edit" ? '<option value="">顶层</option>' : "") +
        options(data.state.nodes.filter((entry) => entry !== item)) +
        "</select>" +
        button(
          action === "edit" ? "move" : "link",
          "预览修改",
          key,
          "primary",
        ) +
        (action === "edit"
          ? button("merge", "合并至所选节点", key) +
            button("split", "拆分到新节点", key)
          : ""),
    );
    if (action === "edit") get("#target").value = item.parent || "";
  }
  if (["move", "link", "merge", "split"].includes(action)) {
    const item = node(key),
      to = get("#target").value || null,
      evidence = item.evidence;
    const plan = draft("手动调整 · " + item.title);
    if (action === "move") {
      plan.edits = [
        {
          id: key,
          title: get("#rename").value,
          aliases: get("#aliases")
            .value.split(/[，,]/)
            .map((alias) => alias.trim())
            .filter(Boolean),
          locked: get("#locked").checked,
          provisional: false,
        },
      ];
      plan.moves = [{ id: key, from: item.parent, to, evidence }];
    }
    if (action === "link") {
      const reason = get("#why").value.trim().replace(/\s+/g, " "),
        type = get("#linkType").value;
      if (!to || !reason) throw Error("请选择目标并说明理由");
      const quote =
        title(key) + " " + relations[type] + " " + title(to) + " · " + reason;
      const saved = await api("note", {
        title: "关联说明 · " + title(key),
        body: quote,
      });
      plan.batch = [saved.id];
      plan.links = [
        {
          from: key,
          to,
          type,
          reason,
          evidence: { source: saved.id, line: 1, quote },
        },
      ];
    }
    if (action === "merge") {
      plan.merges = [{ from: key, to }];
      plan.reason = "合并 " + item.title + " → " + title(to);
    }
    if (action === "split") {
      popup(
        "拆分 · 选择要移动的证据",
        '<input id="newtitle" placeholder="新节点名称">' +
          data.state.claims
            .map((claim, index) =>
              claim.node === key
                ? '<label><input type="checkbox" value="' +
                  index +
                  '">' +
                  escape(claim.text) +
                  "</label>"
                : "",
            )
            .join("") +
          button("divide", "预览拆分", key),
      );
      return;
    }
    await preview(await api("preview", plan));
  }
  if (action === "divide") {
    const claims = [...modal.querySelectorAll(":checked")].map((input) =>
      Number(input.value),
    );
    if (!claims.length) throw Error("请选择主张");
    const id = "n-" + crypto.randomUUID();
    await preview(
      await api("preview", {
        ...draft("拆分 " + title(key)),
        nodes: [
          {
            id,
            parent: node(key).parent,
            kind: "topic",
            title: get("#newtitle").value,
            evidence: data.state.claims[claims[0]].evidence,
          },
        ],
        splits: [{ from: key, to: id, claims }],
      }),
    );
  }
  if (action === "save") {
    const value = (id) => get("#" + id).value.trim();
    const title = value("title"),
      kind = value("kind"),
      parent = value("parent") || null;
    const body = [
      value("body"),
      ...(kind === "requirement"
        ? [
            ["目标", "goal"],
            ["成功标准", "success"],
            ["约束", "limits"],
          ].map(([label, id]) => (value(id) ? label + " · " + value(id) : ""))
        : []),
    ]
      .filter(Boolean)
      .join("　")
      .replace(/\s+/g, " ");
    if (!title || !body) throw Error("请填写标题和正文");
    const decision =
      kind === "decision"
        ? {
            constraints: body,
            choice: value("choice"),
            alternatives: [
              ...(value("option")
                ? [
                    {
                      option: value("option"),
                      reason: value("reason").replace(/\s+/g, " ") || undefined,
                    },
                  ]
                : []),
              ...value("more")
                .split(/\r?\n/)
                .filter((line) => line.trim())
                .map((line) => {
                  const [option, ...parts] = line.split("|");
                  return {
                    option: option.trim(),
                    reason:
                      parts.join("|").trim().replace(/\s+/g, " ") || undefined,
                  };
                }),
            ],
            expected: value("expected") || undefined,
            verify: value("verify") || undefined,
          }
        : undefined;
    const technology = value("technology"),
      reason = value("technicalReason");
    if (technology && !reason) throw Error("请说明关联技术的理由");
    if (decision && !decision.choice) throw Error("请填写当时的选择");
    const record = decision
      ? [
          body,
          decision.choice,
          ...decision.alternatives.flatMap((item) => [
            item.option,
            item.reason,
          ]),
          decision.expected,
          decision.verify,
        ]
          .filter(Boolean)
          .join(" · ")
      : body;
    const quote = (
      record +
      (technology ? " · " + node(technology).title + " · " + reason : "")
    ).replace(/\s+/g, " ");
    const source = await api("note", { body: quote, title });
    const evidence = { source: source.id, quote, line: 1 };
    const id = "n-" + crypto.randomUUID(),
      date = value("date") || undefined;
    await preview(
      await api("preview", {
        ...draft("记录 · " + title),
        batch: [source.id],
        nodes: [{ id, title, parent, kind, date, decision, evidence }],
        claims: [
          {
            node: id,
            text: body,
            kind: kind === "reflection" ? "judgment" : "excerpt",
            date,
            evidence,
          },
        ],
        links: [
          ...(technology
            ? [{ from: id, to: technology, type: "related", reason, evidence }]
            : []),
          ...(kind === "decision" && node(parent)?.kind === "requirement"
            ? [{ from: id, to: parent, type: "solves", reason: body, evidence }]
            : []),
          ...(kind === "result" && node(parent)?.decision
            ? [
                {
                  from: id,
                  to: parent,
                  type: "validates",
                  reason: body,
                  evidence,
                },
              ]
            : []),
        ],
      }),
    );
  }
}
function report(error) {
  if (!dialog.open) return notice(error.message);
  const line = document.createElement("p");
  line.className = "error";
  line.textContent = error.message;
  modal.prepend(line);
}
document.addEventListener("keydown", (event) => {
  if (
    event.target.matches("g[data-action=center]") &&
    ["Enter", " "].includes(event.key)
  ) {
    event.preventDefault();
    handle("center", event.target.dataset.key);
  }
});
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target) handle(target.dataset.action, target.dataset.key).catch(report);
});
let collectOnly = false,
  watching = null,
  syncStatus = "";
function stopWatch() {
  if (watching) clearTimeout(watching.timer);
  watching = null;
  syncStatus = "";
}
async function watch() {
  if (watching) {
    stopWatch();
    render();
    return;
  }
  const folder = await window.showDirectoryPicker({ mode: "read" });
  const name = prompt(
    "只读同步到哪个知识库？关闭页面或切换库后停止。",
    folder.name,
  )?.trim();
  if (!name) return;
  space = name;
  selected = "";
  page = 0;
  const session = { files: new Map(), auto: false, branch: false };
  watching = session;
  async function scan(handle, prefix = "") {
    for await (const [name, entry] of handle.entries()) {
      if (session !== watching) return;
      if (name.startsWith(".")) continue;
      if (entry.kind === "directory") {
        await scan(entry, prefix + name + "/");
        continue;
      }
      if (!/\.md$/i.test(name)) continue;
      const file = await entry.getFile();
      const path = prefix + name;
      const stamp = file.lastModified + "-" + file.size;
      if (session.files.get(path) === stamp) continue;
      const body = await file.text();
      if (session !== watching) return;
      if (body.trim()) {
        const result = await api("collect", [{ path, body }]);
        if (result.added) session.added.push(...result.ids);
      }
      session.files.set(path, stamp);
    }
  }
  async function tick() {
    try {
      session.added = [];
      const authorizedAtStart = session.auto,
        branchAtStart = session.branch;
      await scan(folder);
      if (session !== watching) return;
      syncStatus =
        folder.name +
        " · 已扫描 " +
        session.files.size +
        " 篇 · " +
        new Date().toLocaleTimeString();
      if (session.added.length && session.added.length <= 6) {
        try {
          const auto = Boolean(authorizedAtStart && session.auto);
          if (auto && get("#syncStatus"))
            get("#syncStatus").textContent = "已发现变更，正在等待模型提案…";
          const branch = branchAtStart && session.branch;
          const draft = await api(
            branch
              ? auto
                ? "autoGrow"
                : "autoLocal"
              : auto
                ? "grow"
                : "local",
            session.added,
            auto,
          );
          if (session !== watching) return;
          if (draft.revision)
            syncStatus += " · 新分支已自动保存到版本 " + draft.revision;
          else if (draft.manual) syncStatus += " · 待审阅，" + draft.manual;
          else if (draft.plan)
            syncStatus += auto ? " · 已生成模型提案" : " · 已生成本地提案";
        } catch (error) {
          if (session !== watching) return;
          syncStatus += " · 部分内容需手动整理";
        }
      }
      if (session.added.length > 6)
        syncStatus += " · 本轮超过 6 篇，请分批勾选";
      if (
        page === 0 &&
        !dialog.open &&
        (session.added.length || !session.timer)
      ) {
        const selection = new Map(
          [...document.querySelectorAll(".pickSource")].map((input) => [
            input.value,
            input.checked,
          ]),
        );
        await load();
        for (const input of document.querySelectorAll(".pickSource"))
          if (selection.has(input.value))
            input.checked = selection.get(input.value);
      } else if (get("#syncStatus"))
        get("#syncStatus").textContent = syncStatus;
      if (session === watching) session.timer = setTimeout(tick, 30000);
    } catch (error) {
      if (session === watching) {
        stopWatch();
        notice(error.message);
        if (page === 0) await load();
      }
    }
  }
  syncStatus = "正在扫描 " + folder.name;
  await load();
  await tick();
}
get("#import").onclick = () => {
  collectOnly = false;
  get("#files").click();
};
get("#space").onchange = (event) => {
  stopWatch();
  space = event.target.value;
  selected = "";
  page = 0;
  load().catch(report);
};
document.onchange = (event) => {
  if (event.target.id === "kind") {
    get("#decision").hidden = event.target.value !== "decision";
    get("#requirement").hidden = event.target.value !== "requirement";
  }
};
get("#files").onchange = async (event) => {
  try {
    const raw = collectOnly;
    collectOnly = false;
    const files = [...event.target.files].filter(
      (file) =>
        /\.md$/i.test(file.name) &&
        !file.webkitRelativePath
          .split("/")
          .some((part) => part.startsWith(".")),
    );
    event.target.value = "";
    if (!files.length) throw Error("没有找到 Markdown");
    const vault = files[0].webkitRelativePath.split("/")[0];
    const name = prompt("目标知识库名称（同名会同步到已有库）", vault)?.trim();
    if (!name) return;
    stopWatch();
    space = name;
    page = 0;
    selected = "";
    await load();
    const notes = await Promise.all(
      files.map(async (file) => ({
        path: file.webkitRelativePath.slice(vault.length + 1),
        body: await file.text(),
      })),
    );
    if (space !== name) return;
    if (raw) {
      const result = await api(
        "collect",
        notes.filter((note) => note.body.trim()),
      );
      await load();
      notice("新增 " + result.added + " 份原文");
      return;
    }
    await preview(
      await api(
        "import",
        notes.filter((note) => note.body.trim()),
      ),
    );
  } catch (error) {
    report(error);
  }
};
get("#search").onkeydown = async (event) => {
  if (event.key !== "Enter") return;
  const query = event.target.value.trim();
  if (!query) return;
  try {
    const result = await api("ask", query);
    const matches = [
      ...new Set([
        ...result.results.map((item) => item.node.id),
        ...result.ranked.map((item) => item.id),
      ]),
    ];
    panel.innerHTML =
      heading(query) +
      (data.ai ? button("answer", "让 " + data.ai + " 回答", query) : "") +
      "<h3>相关知识</h3>" +
      nodes(matches.map(node)) +
      result.results
        .flatMap((item) => item.alternatives || [])
        .map(
          (item) =>
            "<p>" +
            escape(item.option) +
            " · 未选理由 " +
            escape(item.reason) +
            "</p>",
        )
        .join("") +
      "<h3>原文摘录</h3>" +
      (result.excerpts
        .slice(0, 50)
        .map((item) => "<p>" + escape(item.quote) + cite(item) + "</p>")
        .join("") || empty);
  } catch (error) {
    report(error);
  }
};
document.onkeydown = (event) => {
  if (
    event.key === "/" &&
    !dialog.open &&
    !["INPUT", "TEXTAREA"].includes(event.target.tagName)
  ) {
    event.preventDefault();
    get("#search").focus();
  }
};
load().catch(report);
