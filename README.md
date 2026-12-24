# Personal Wiki

## 本机 Obsidian 阅读与整理

使用 Node.js 24，在项目中运行 `npm ci` 和 `npm start`，然后打开 [本机页面](http://127.0.0.1:4173)。只监听 IPv4 回环地址。页面默认不调用模型，也不抓取外部网页。仅在自己信任的电脑上使用，同机其他进程仍可以访问此端口。

选择「导入 Obsidian」并指定一个 Vault 文件夹。只处理非隐藏的 Markdown，单次请求上限 32 MB。不同 Vault 请指定不同库名。原文立即存入本地 SQLite，目录、摘录和可解析的双链需审阅确认。再次选择相同目录和库名可追加新版本。旧版摘录和关联会保留，重命名按新文件处理，删除不会同步。此功能不改写原文件，也不持续监听文件变化。

数据默认保存在用户主目录的 .personal-wiki 下，可用 WIKI_HOME 指定其他目录。WIKI_PORT 设置本地端口。显式使用 WIKI_CODEX=1 启动并在页面确认后，Codex 可处理本库资料，可能发送给外部模型。本地相似度使用字词频率和余弦排序。浏览器测试需要设置 WIKI_BROWSER 为 Chrome 可执行文件路径。

用 TypeScript、Node.js 和 SQLite 维护个人知识库。可从空目录开始，逐篇保存原文、审阅分类和关联，回查当时的技术决策，导出 Obsidian 阅读副本。

## 五分钟跑通

需要 Node.js 24 或更高版本。克隆仓库后，在仓库根目录用 Bash 或 Zsh 执行以下命令。示例使用虚构的智能眼镜传输笔记。

```sh
npm ci
npm test
workspace=$(mktemp -d)
wiki() { node src/cli.ts "$workspace" "$@"; }
wiki init
wiki ingest examples/first.md
```

复制输出中的完整来源 ID，替换下文的 SOURCE。运行 suggest 后查看 paths、claims 和 warnings。确认内容符合原文后，用返回的 token 替换 TOKEN。

```sh
wiki suggest SOURCE
wiki apply TOKEN
wiki ingest examples/second.md
wiki suggest SECOND_SOURCE
```

第二篇应建议把「智能眼镜 → 断点续传」调整为「智能眼镜 → 数据同步 → 断点续传」。原页面 ID 不变。可用 `wiki apply SECOND_TOKEN` 接受，或用 `wiki reject SECOND_TOKEN "分组依据不足"` 拒绝。拒绝后仍可搜索原文，同一提案保留拒绝记录。修改依据后可重新 preview。

```sh
wiki search 恢复
wiki ask 断点续传有哪些证据
wiki review
wiki history
wiki export "$workspace/vault"
```

用 Obsidian 打开 vault，从首页进入。每次导出需要新目录，手写笔记放到独立目录。临时工作区仅供体验。长期使用请把 workspace 改为仓库之外的持久目录，已有库直接使用，无需重复 init。关闭 CLI 后备份整个工作区。

## 日常操作

| 命令 | 用途 |
| --- | --- |
| `ingest FILE [ORIGIN]` | 存入 UTF-8 Markdown 或 TXT。默认以绝对路径标识来源，可传入固定来源名或原始链接。相同内容共用快照，同一来源的新内容产生新版本。 |
| `suggest SOURCE` | 按 Markdown 标题层级生成暂定路径和逐行摘录。相同标题会提出复用建议，请先核对含义。没有标题的文本可用 Agent 整理。 |
| `show ID` | 查看原文与版本，或查看节点、主张、子项与双向关联。 |
| `context`、`schema`、`brief SOURCE` | 查看当前图、提案 JSON Schema 或带行号的 Agent 输入。 |
| `preview FILE` | 校验提案，展示路径差异、受影响的关联和完整操作。 |
| `apply TOKEN`、`reject TOKEN REASON` | 处理已预览提案。提交时重新检查当前版本，过期提案需重新生成。 |
| `review` | 查看待整理来源、暂定分类、未验证决策、冲突和提案状态。 |
| `restore REV BASE` | 以当前版本 BASE 为前提，把整张知识图恢复到 REV，追加一条新历史。保留全部原文和历史，可再次恢复。 |

## Agent 与隐私

默认离线。可按 [Agent 操作指南](AGENT.md) 用 Codex 或其他程序生成语义提案。只有显式运行 propose 才调用指定程序。ask 使用关键词和名称匹配返回相关记录、原句及未知项，复杂问答建议交给获准的 Agent 核对。

SQLite 保存原文和每次提交后的完整图快照，适合单人小型知识库。每个工作区使用独立数据库。工作和个人资料请分别存放。数据库、提案、日志及导出包含明文，可能含本机路径和敏感资料。不要提交这些文件。发布前请检查 Git 暂存区。请勿把真实资料放在 src、test 或 examples。

## 边界与开发

首版支持插层、移动、改名、路径锁定、冲突并存和整版恢复。合并与拆分、自动抓取、后台整理、向量检索和增量同步暂未提供。证据检查验证行号和原句，语义是否成立仍需审阅。标题规则只解析常见的井号标题。重导已存在的旧内容会复用原版本。

`npm test` 执行严格类型检查和 Node 测试。入口在 [src/cli.ts](src/cli.ts)，提案结构和校验在 [src/model.ts](src/model.ts)，SQLite 事务在 [src/store.ts](src/store.ts)。

MIT License
