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
async function api(action, value) {
  const current = space;
  const response = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
      escape(entry.kind) +
      (entry.provisional ? " · 暂定" : "") +
      "</span> " +
      cite(entry.evidence) +
      button("edit", "调整分类", entry.id) +
      button("relate", "添加关联", entry.id) +
      button("page", "查看图谱", 1) +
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
            "<p><small>" +
            escape(item.date || item.kind) +
            "</small>　" +
            escape(item.text) +
            cite(item.evidence) +
            "</p>",
        )
        .join("") +
      "<h3>关联与依据</h3>" +
      (state.links
        .filter((link) => [link.from, link.to].includes(entry.id))
        .map((link) =>
          row(
            "node",
            title(link.from) + " → " + title(link.to),
            link.type + " · " + link.reason,
            link.from === entry.id ? link.to : link.from,
          ),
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
      (state.nodes.length
        ? "<h3>主题目录</h3>" +
          nodes(children(null)) +
          "<h3>最近收录</h3>" +
          nodes(state.nodes.slice(-6).reverse())
        : '<div class="empty"><svg viewBox="0 0 240 135"><path d="M24 42L112 70 196 25M112 70L183 112M112 70L58 111" stroke="#8fb8aa" stroke-width="2" fill="none"/>' +
          [
            [24, 42],
            [196, 25],
            [183, 112],
            [58, 111],
            [112, 70],
          ]
            .map(
              ([left, top], index) =>
                '<circle cx="' +
                left +
                '" cy="' +
                top +
                '" r="' +
                (index === 4 ? 20 : 11) +
                '" fill="' +
                ["#93c3b2", "#cc976b", "#549581", "#b1c9bf", "#176956"][index] +
                '"/>',
            )
            .join("") +
          "</svg><h2>从你的 Obsidian 笔记开始</h2><p>选择本地库文件夹，预览目录和双链。原始文件保持不变。</p>" +
          button("pick", "选择本地文件夹", "", "primary") +
          "</div>") +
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
      (data.ai ? button("organize", "Codex 整理") : "") +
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
    panel.innerHTML += data.history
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
      '</select><input type="date" id="date"><textarea id="body" placeholder="背景、经过、观察或反思"></textarea><div id="decision" hidden><input id="choice" placeholder="当时的选择"><input id="option" placeholder="备选方案"><input id="reason" placeholder="未选原因，留空表示未知"><input id="expected" placeholder="预期结果"></div>' +
      button("save", "预览记录", "", "primary");
}
function graph() {
  const list = data.state.nodes;
  if (!list.length) {
    panel.innerHTML += empty;
    return;
  }
  const width = Math.max(800, list.length * 38);
  const coords = new Map(
    list.map((item, index) => {
      const angle = (index * 2 * Math.PI) / list.length;
      return [
        item.id,
        [
          width / 2 + Math.cos(angle) * width * 0.35,
          width * 0.36 + Math.sin(angle) * width * 0.28,
        ],
      ];
    }),
  );
  const edges = [
    ...data.state.links,
    ...list
      .filter((item) => item.parent)
      .map((item) => ({ from: item.parent, to: item.id })),
  ];
  panel.innerHTML +=
    '<p>实线表示目录层级，虚线表示知识关联。点击节点查看原文和依据。</p><svg class="graph" viewBox="0 0 ' +
    width +
    " " +
    width * 0.72 +
    '">' +
    edges
      .map((link) => {
        const [left, top] = coords.get(link.from),
          [end, bottom] = coords.get(link.to);
        return (
          '<line class="' +
          (link.type ? "semantic" : "") +
          '" x1="' +
          left +
          '" y1="' +
          top +
          '" x2="' +
          end +
          '" y2="' +
          bottom +
          '"/>'
        );
      })
      .join("") +
    list
      .map((item) => {
        const [left, top] = coords.get(item.id);
        return (
          '<g data-action="node" data-key="' +
          item.id +
          '" transform="translate(' +
          left +
          " " +
          top +
          ')"><circle r="10" fill="' +
          (item.parent ? "#69a899" : "#166a58") +
          '"/><text text-anchor="middle" y="29">' +
          escape(item.title.slice(0, 14)) +
          "</text></g>"
        );
      })
      .join("") +
    "</svg>";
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
      (result.warnings?.length
        ? "<p>未解析的双链　" + escape(result.warnings.join("、")) + "</p>"
        : "") +
      "<details " +
      (plan.merges?.length ||
      plan.splits?.length ||
      plan.links.length ||
      plan.edits.length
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
async function handle(action, key) {
  if (action === "pick") get("#files").click();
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
        (data.ai ? button("extract", "Codex 提取", source) : "") +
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
    if (plan.base !== data.base)
      json({ ...plan, base: data.base, reason: "重新核对 · " + plan.reason });
    else await preview(await api("preview", plan));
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
  if (["organize", "extract", "answer"].includes(action)) {
    if (!confirm("将本库相关材料交给 Codex 处理，可能调用外部模型。确认继续？"))
      return;
    notice("Codex 正在处理…");
    const result = await api(action, key);
    if (action === "answer")
      popup("回答", "<pre>" + escape(result.answer) + "</pre>");
    else await preview(result);
  }
  if (action === "edit" || action === "relate") {
    const item = node(key);
    popup(
      action === "edit" ? "调整分类" : "添加关联",
      (action === "edit"
        ? '<input id="rename" value="' + escape(item.title) + '">'
        : '<input id="why" placeholder="关联理由">') +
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
        { id: key, title: get("#rename").value, provisional: false },
      ];
      plan.moves = [{ id: key, from: item.parent, to, evidence }];
    }
    if (action === "link")
      plan.links = [
        { from: key, to, type: "related", reason: get("#why").value, evidence },
      ];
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
    const body = value("body").replace(/\s+/g, " ");
    if (!title || !body) throw Error("请填写标题和正文");
    const decision =
      kind === "decision"
        ? {
            constraints: body,
            choice: value("choice"),
            alternatives: value("option")
              ? [
                  {
                    option: value("option"),
                    reason: value("reason") || undefined,
                  },
                ]
              : [],
            expected: value("expected") || undefined,
          }
        : undefined;
    const quote = decision ? JSON.stringify(decision) : body;
    const source = await api("note", { body: quote, title });
    const evidence = { source: source.id, quote, line: 1 };
    const id = "n-" + crypto.randomUUID(),
      date = value("date") || undefined;
    await preview(
      await api("preview", {
        ...draft("记录 · " + title),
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
        links:
          kind === "result" && node(parent)?.decision
            ? [
                {
                  from: id,
                  to: parent,
                  type: "validates",
                  reason: body,
                  evidence,
                },
              ]
            : [],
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
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target) handle(target.dataset.action, target.dataset.key).catch(report);
});
get("#import").onclick = () => get("#files").click();
get("#space").onchange = (event) => {
  space = event.target.value;
  selected = "";
  page = 0;
  load().catch(report);
};
document.onchange = (event) => {
  if (event.target.id === "kind")
    get("#decision").hidden = event.target.value !== "decision";
};
get("#files").onchange = async (event) => {
  try {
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
      (data.ai ? button("answer", "让 Codex 回答", query) : "") +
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
