import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { Project, Revision, StorageState } from "../lib/domain/blueprint";
import {
  HttpError,
  type Commit,
  type ReviewChange,
  type StateUpdate,
  type Snapshot,
  storageSchema,
  type ProjectBackup,
  backupLimit,
} from "../lib/domain/protocol";

export interface Summary {
  id: string;
  name: string;
  created: number;
  updated: number;
  count: number;
  engine: Revision["engine"];
  request: string;
  latest: string;
  archived: number | null;
}

export class StudioStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    const db = (this.db = new DatabaseSync(path));
    db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS project (
        id TEXT PRIMARY KEY, name TEXT NOT NULL,
        created INTEGER NOT NULL, updated INTEGER NOT NULL,
        latest TEXT NOT NULL, archived INTEGER,
        state TEXT NOT NULL DEFAULT '{}', state_version INTEGER NOT NULL DEFAULT 0, last_operation TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS revision (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
        created INTEGER NOT NULL, prompt TEXT NOT NULL,
        engine TEXT NOT NULL, payload TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS revisions_by_project ON revision(project_id);
      CREATE TABLE IF NOT EXISTS review (
        revision_id TEXT NOT NULL REFERENCES revision(id) ON DELETE CASCADE,
        item TEXT NOT NULL, PRIMARY KEY(revision_id,item)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS recent ON project(archived,updated DESC);
    `);
    const columns = new Set(
      db
        .prepare("PRAGMA table_info(project)")
        .all()
        .map((c) => c.name),
    );
    if (!columns.has("state_version")) {
      db.exec("ALTER TABLE project ADD COLUMN state_version INTEGER NOT NULL DEFAULT 0");
    }
    if (!columns.has("last_operation")) db.exec("ALTER TABLE project ADD COLUMN last_operation TEXT");
  }

  private transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = action();
      this.db.exec("COMMIT");
      return value;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  list(): Summary[] {
    return this.db
      .prepare(
        `SELECT p.id,p.name,p.created,p.updated,p.latest,p.archived,
      r.engine,r.prompt AS request,(SELECT COUNT(*) FROM revision v WHERE v.project_id=p.id) AS count
      FROM project p JOIN revision r ON p.latest=r.id ORDER BY p.updated DESC, p.rowid DESC`,
      )
      .all() as unknown as Summary[];
  }

  private find(id: string) {
    const p = this.db
      .prepare("SELECT id,name,created,updated,archived,latest FROM project WHERE id=?")
      .get(id);
    if (!p) throw new HttpError(404, "找不到这个项目，可能已经移入回收站。");
    return p;
  }

  project(id: string): Project {
    const p = this.find(id);
    if (p.archived) throw new HttpError(404, "请先从回收站恢复项目。");
    const versions = this.db
      .prepare("SELECT payload FROM revision WHERE project_id=? ORDER BY rowid")
      .all(id)
      .map((r) => JSON.parse(String(r.payload)) as Revision);
    const checked = this.checked(String(p.latest));
    return {
      id,
      name: String(p.name),
      created: Number(p.created),
      updated: Number(p.updated),
      versions,
      ...(checked.length ? { checked } : {}),
    };
  }

  private checked(revisionId: string) {
    return this.db
      .prepare("SELECT item FROM review WHERE revision_id=? ORDER BY item")
      .all(revisionId)
      .map((r) => String(r.item));
  }

  // Manual observations are specific to a built version. They never alter user
  // data, and a restored version or an imported project needs its own review.
  review(id: string, { revisionId, key, checked }: ReviewChange) {
    return this.transaction(() => {
      const p = this.find(id);
      if (p.archived) throw new HttpError(404, "项目已移入回收站。");
      if (p.latest !== revisionId) throw new HttpError(409, "另一个窗口已切换版本，请刷新后再验收。");
      this.db
        .prepare(
          checked
            ? "INSERT OR IGNORE INTO review(revision_id,item) VALUES(?,?)"
            : "DELETE FROM review WHERE revision_id=? AND item=?",
        )
        .run(revisionId, key);
      return this.checked(revisionId);
    });
  }

  backup(id: string): ProjectBackup {
    return this.transaction(() => {
      const { name, versions } = this.project(id);
      const { state } = this.snapshot(id);
      const backup: ProjectBackup = { format: "kite.project", version: 1, name, versions, state };
      if (versions.length > 500 || Buffer.byteLength(JSON.stringify(backup)) > backupLimit)
        throw new HttpError(413, "项目超过 20 MB 或 500 个版本，请关闭服务后备份完整的数据目录。");
      return backup;
    });
  }

  importCopy(backup: ProjectBackup) {
    // Assign independent identities inside one transaction. Imported code is
    // stored as text, never executed here or auto-opened in the studio.
    return this.transaction(() => {
      const id = randomUUID();
      const name = backup.name.slice(0, 55) + " · 副本";
      const now = Date.now();
      const copies = backup.versions.map((r) => ({ ...r, id: randomUUID() }));
      this.db
        .prepare("INSERT INTO project(id,name,created,updated,latest,state) VALUES(?,?,?,?,?,?)")
        .run(id, name, now, now, copies[copies.length - 1].id, JSON.stringify(backup.state));
      for (const version of copies) this.insertVersion(id, version);
      return { id, name };
    });
  }

  private insertVersion(id: string, revision: Revision) {
    this.db
      .prepare("INSERT INTO revision(id,project_id,created,prompt,engine,payload) VALUES(?,?,?,?,?,?)")
      .run(
        revision.id,
        id,
        revision.created,
        revision.request,
        revision.engine,
        JSON.stringify(revision),
      );
  }

  commit({ id, name, base, revision }: Commit) {
    return this.transaction(() => {
      const row = this.db.prepare("SELECT latest,archived,updated FROM project WHERE id=?").get(id);
      const now = Date.now();
      // Network retries are idempotent. Reject stale edits instead of replacing a newer version.
      if (row?.latest === revision.id) return Number(row.updated);
      if (row?.archived || base !== (row?.latest ?? null))
        throw new HttpError(409, "其他页面已修改此项目，请刷新后重试。");
      if (this.db.prepare("SELECT id FROM revision WHERE id=?").get(revision.id))
        throw new HttpError(409, "版本标识重复。");
      if (!row)
        this.db
          .prepare("INSERT INTO project(id,name,created,updated,latest) VALUES(?,?,?,?,?)")
          .run(id, name, now, now, revision.id);
      this.insertVersion(id, revision);
      if (row)
        this.db.prepare("UPDATE project SET updated=?,latest=? WHERE id=?").run(now, revision.id, id);
      return now;
    });
  }

  rename(id: string, name: string) {
    this.find(id);
    this.db.prepare("UPDATE project SET name=?,updated=? WHERE id=?").run(name, Date.now(), id);
  }
  archive(id: string, enabled: boolean) {
    this.find(id);
    this.db.prepare("UPDATE project SET archived=? WHERE id=?").run(enabled ? Date.now() : null, id);
  }
  snapshot(id: string): Snapshot {
    const row = this.db
      .prepare("SELECT state,state_version FROM project WHERE id=? AND archived IS NULL")
      .get(id);
    if (!row) throw new HttpError(404, "项目不可用。");
    return { state: JSON.parse(String(row.state)), version: Number(row.state_version) };
  }
  updateState(id: string, input: StateUpdate) {
    return this.transaction(() => {
      const current = this.snapshot(id);
      const state: StorageState = Object.assign(Object.create(null), input.clear ? {} : current.state);
      for (const [name, value] of Object.entries(input.changes)) {
        if (value === null) delete state[name];
        else state[name] = value;
      }
      const parsed = storageSchema.safeParse(state);
      if (!parsed.success) throw new HttpError(400, "应用数据超过 2 MB 或格式不正确，本次更改未保存。");
      const next = JSON.stringify(parsed.data);
      // A retry must match the exact committed operation. Equality on its own
      // could give a stale tab a fresh version without seeing the other keys.
      const unchanged = next === JSON.stringify(current.state);
      if (current.version !== input.base) {
        const retry =
          unchanged &&
          input.base + 1 === current.version &&
          input.operationId &&
          this.db.prepare("SELECT last_operation FROM project WHERE id=?").get(id)?.last_operation ===
            input.operationId;
        if (!retry)
          throw new HttpError(409, "另一窗口已修改数据，本次操作未保存。请载入最新数据后重试。");
      }
      if (unchanged) return { version: current.version };
      this.db
        .prepare(
          "UPDATE project SET state=?,state_version=state_version+1,last_operation=? WHERE id=? AND archived IS NULL",
        )
        .run(next, input.operationId ?? null, id);
      return { version: current.version + 1 };
    });
  }
  close() {
    this.db.close();
  }
}
