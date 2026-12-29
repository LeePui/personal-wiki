import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  change,
  check,
  hash,
  planSchema,
  type Evidence,
  type State,
} from "./model.ts";

export type Source = {
  id: string;
  origin: string;
  version: number;
  body: string;
  created: string;
};
export class Wiki {
  db: DatabaseSync;
  workspace: string;
  constructor(dir: string, init = false) {
    const file = join(dir, "wiki.sqlite");
    check(
      init ? !existsSync(file) : existsSync(file),
      init ? "工作区已存在" : "请先 init",
    );
    if (init) mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA busy_timeout=5000");
    if (init) {
      this.db.exec(
        "BEGIN IMMEDIATE; CREATE TABLE identity(id TEXT PRIMARY KEY); CREATE TABLE sources(id TEXT PRIMARY KEY,origin TEXT,version INTEGER,body TEXT,created TEXT,UNIQUE(origin,version)); CREATE TABLE revisions(rev INTEGER PRIMARY KEY,created TEXT,event TEXT,state TEXT); CREATE TABLE reviews(token TEXT PRIMARY KEY,plan TEXT,status TEXT,note TEXT);",
      );
      this.db.exec(
        "CREATE TABLE locations(origin TEXT,version INTEGER,source TEXT REFERENCES sources(id),PRIMARY KEY(origin,version),UNIQUE(origin,source))",
      );
      this.db.prepare("INSERT INTO identity VALUES (?)").run(randomUUID());
      this.db
        .prepare("INSERT INTO revisions VALUES (0,?,?,?)")
        .run(
          new Date().toISOString(),
          "{}",
          '{"nodes":[],"claims":[],"links":[]}',
        );
      this.db.exec("COMMIT");
    }
    this.workspace = String(
      this.db.prepare("SELECT id FROM identity").get()!.id,
    );
  }
  transaction<Result>(work: () => Result) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  current(rev?: number) {
    const row =
      rev === undefined
        ? this.db
            .prepare("SELECT * FROM revisions ORDER BY rev DESC LIMIT 1")
            .get()
        : this.db.prepare("SELECT * FROM revisions WHERE rev=?").get(rev);
    check(row, "版本不存在");
    return {
      workspace: this.workspace,
      base: Number(row.rev),
      state: JSON.parse(String(row.state)) as State,
    };
  }
  sources() {
    return this.db
      .prepare("SELECT * FROM sources ORDER BY rowid")
      .all() as unknown as Source[];
  }
  source(key: string) {
    const source = this.db
      .prepare("SELECT * FROM sources WHERE id=?")
      .get(key) as unknown as Source;
    check(source, "来源不存在");
    return source;
  }
  ingest(file: string, origin = resolve(file)) {
    check(
      /\.(md|txt)$/i.test(file) && origin.trim(),
      "需要 Markdown 或 TXT 和有效来源",
    );
    const body = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(readFileSync(file));
    return this.capture(body, origin);
  }
  capture(body: string, origin: string) {
    check(origin.trim(), "来源不能为空");
    check(body.trim() && !body.includes("\0"), "空文件或非文本");
    const id = "s-" + hash(body);
    return this.transaction(() => {
      const existing = this.db
        .prepare("SELECT version FROM locations WHERE origin=? AND source=?")
        .get(origin, id);
      if (existing)
        return { id, version: Number(existing.version), duplicate: true };
      const version =
        Number(
          this.db
            .prepare("SELECT count(*) AS total FROM locations WHERE origin=?")
            .get(origin)!.total,
        ) + 1;
      const inserted = this.db
        .prepare("INSERT OR IGNORE INTO sources VALUES(?,?,?,?,?)")
        .run(id, origin, version, body, new Date().toISOString());
      this.db
        .prepare("INSERT INTO locations VALUES(?,?,?)")
        .run(origin, version, id);
      return { id, version, duplicate: inserted.changes === 0 };
    });
  }
  locations(id: string) {
    return this.db
      .prepare("SELECT origin,version FROM locations WHERE source=?")
      .all(id);
  }
  verify(ev: Evidence) {
    const line = this.source(ev.source).body.split(/\r?\n/)[ev.line - 1];
    check(line?.includes(ev.quote), "引文与来源行不符");
  }
  verifier() {
    const cache = new Map<string, string[]>();
    return (ev: Evidence) => {
      if (!cache.has(ev.source))
        cache.set(ev.source, this.source(ev.source).body.split(/\r?\n/));
      check(
        cache.get(ev.source)?.[ev.line - 1]?.includes(ev.quote),
        "引文与来源行不符",
      );
    };
  }
  preview(input: unknown) {
    const plan = planSchema.parse(input);
    const { base, state } = this.current();
    check(
      plan.workspace === this.workspace && base === plan.base,
      "工作区不符或提案过期",
    );
    const result = change(state, plan, this.verifier());
    const value = JSON.stringify(plan);
    const token = hash(value);
    this.db
      .prepare("INSERT OR IGNORE INTO reviews VALUES(?,?,'pending','')")
      .run(token, value);
    const review = this.db
      .prepare("SELECT status,note FROM reviews WHERE token=?")
      .get(token);
    return {
      token,
      status: String(review?.status),
      note: String(review?.note ?? ""),
      plan,
      paths: result.paths,
      affected: result.affected,
    };
  }
  save(base: number, event: unknown, state: State) {
    this.db
      .prepare("INSERT INTO revisions VALUES(?,?,?,?)")
      .run(
        base + 1,
        new Date().toISOString(),
        JSON.stringify(event),
        JSON.stringify(state),
      );
    return { revision: base + 1 };
  }
  decide(token: string, rejection?: string) {
    return this.transaction(() => {
      const row = this.db
        .prepare("SELECT plan FROM reviews WHERE token=? AND status='pending'")
        .get(token);
      check(row, "提案不存在或已处理");
      if (rejection !== undefined) check(rejection.trim(), "请说明拒绝理由");
      this.db
        .prepare("UPDATE reviews SET status=?,note=? WHERE token=?")
        .run(rejection ? "rejected" : "applied", rejection ?? "", token);
      if (rejection) return { rejected: true };
      const plan = planSchema.parse(JSON.parse(String(row.plan)));
      const { base, state } = this.current();
      check(
        base === plan.base && this.workspace === plan.workspace,
        "提案已过期",
      );
      const result = change(state, plan, this.verifier());
      const touched = new Set([
        ...plan.claims.map((item) => item.node),
        ...plan.links.flatMap((item) => [item.from, item.to]),
        ...plan.edits.map((item) => item.id),
        ...(plan.merges ?? []).flatMap((item) => [item.from, item.to]),
        ...(plan.splits ?? []).flatMap((item) => [item.from, item.to]),
      ]);
      const labels = Object.fromEntries(
        [...state.nodes, ...result.state.nodes]
          .filter((item) => touched.has(item.id))
          .map((item) => [item.id, item.title]),
      );
      return this.save(
        base,
        { plan, paths: result.paths, labels },
        result.state,
      );
    });
  }
  restore(rev: number, expected: number) {
    return this.transaction(() => {
      const { base } = this.current();
      check(base === expected && rev < base, "恢复基线不符");
      return this.save(base, { restore: rev }, this.current(rev).state);
    });
  }
  history() {
    return this.db
      .prepare("SELECT rev,created,event FROM revisions ORDER BY rev")
      .all()
      .map((row) => ({
        rev: Number(row.rev),
        created: String(row.created),
        event: JSON.parse(String(row.event)),
      }));
  }
}
