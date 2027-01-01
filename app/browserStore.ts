import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from "idb";
import type { Summary } from "../server/store";
import type { Project, Revision } from "../lib/domain/blueprint";
import {
  HttpError,
  backupLimit,
  backupSchema,
  changesSchema,
  commitSchema,
  renameSchema,
  reviewChangeSchema,
  type Commit,
  type ProjectBackup,
  type ReviewChange,
  type Snapshot,
  type StateUpdate,
} from "../lib/domain/protocol";
import { nextState } from "../lib/domain/state";

// This backend is selected only in the static build. Keep application state
// separate so a single keystroke never rewrites the project's source history.
type Head = Summary & { checked?: string[] };
interface Schema extends DBSchema {
  projects: { key: string; value: Head };
  versions: { key: [string, number]; value: Revision; indexes: { byId: string } };
  states: { key: string; value: Snapshot & { lastOperation?: string } };
}
type Mode = "readonly" | "readwrite";
type Tx<M extends Mode = Mode> = IDBPTransaction<Schema, ["projects", "versions", "states"], M>;

function metadata(id: string, name: string, version: Revision, count: number, created: number): Head {
  return {
    id,
    name,
    created,
    updated: Date.now(),
    latest: version.id,
    count,
    request: version.request,
    engine: version.engine,
    archived: null,
  };
}

async function head(tx: Tx, id: string, includeArchived = false) {
  const row = await tx.objectStore("projects").get(id);
  if (!row)
    throw new HttpError(404, "这个浏览器中没有该项目。请回到创建时使用的浏览器，或导入项目备份。");
  if (row.archived && !includeArchived) throw new HttpError(404, "请先从回收站恢复项目。");
  return row;
}

async function history(tx: Tx, row: Head): Promise<Project> {
  const { id, name, created, updated, checked, count } = row;
  const versions = await tx.objectStore("versions").getAll(IDBKeyRange.bound([id, 1], [id, count]));
  if (versions.length !== count) throw new HttpError(409, "版本记录不完整，请尝试恢复备份。");
  return { id, name, created, updated, versions, ...(checked?.length ? { checked } : {}) };
}

function enforceSize(doc: ProjectBackup) {
  if (doc.versions.length > 500 || new Blob([JSON.stringify(doc)]).size > backupLimit)
    throw new HttpError(413, "单个备份最多 500 个版本、20 MB。");
}

export function createBrowserStore(name = "kite-studio") {
  let opened: Promise<IDBPDatabase<Schema>> | undefined;
  function connect() {
    opened ??= openDB<Schema>(name, 1, {
      upgrade(db) {
        db.createObjectStore("projects", { keyPath: "id" });
        db.createObjectStore("versions").createIndex("byId", "id", { unique: true });
        db.createObjectStore("states");
      },
      blocking(_old, _new, event) {
        (event.target as IDBDatabase).close();
        opened = undefined;
      },
      terminated() {
        opened = undefined;
      },
    });
    return opened;
  }

  async function run<M extends Mode, T>(mode: M, action: (tx: Tx<M>) => Promise<T>): Promise<T> {
    let tx: Tx<M> | undefined;
    try {
      const db = await connect();
      tx = db.transaction(["projects", "versions", "states"], mode);
      // IDB may abort on quota errors even after the last put() resolves.
      const result = await action(tx);
      await tx.done;
      return result;
    } catch (error) {
      if (tx) {
        try {
          tx.abort();
        } catch {
          /* already finished */
        }
        await tx.done.catch(() => {});
      } else opened = undefined;
      if (error instanceof HttpError) throw error;
      if (error instanceof DOMException) {
        if (error.name === "ConstraintError") throw new HttpError(409, "版本标识重复，请刷新后重试。");
        if (error.name === "QuotaExceededError")
          throw new HttpError(413, "浏览器空间不足，请导出项目备份后再试。");
      }
      throw new HttpError(400, "无法读写浏览器存储。请允许本站保存数据，并使用普通窗口打开。");
    }
  }
  return {
    settings: async () => ({
      product: "kite-app-studio",
      version: "1.0.0",
      defaultModel: "local",
      models: [] as string[],
    }),
    list: () =>
      run("readonly", async (tx) => {
        const rows = await tx.objectStore("projects").getAll();
        return rows.sort((a, b) => b.updated - a.updated || b.created - a.created);
      }),
    project: (id: string) => run("readonly", async (tx) => history(tx, await head(tx, id))),
    commit: async (raw: Commit) => {
      const { id, name, revision, base } = commitSchema.parse(raw);
      return run("readwrite", async (tx) => {
        const projects = tx.objectStore("projects");
        const prev = await projects.get(id);
        if (prev?.latest === revision.id) return { updated: prev.updated };
        if (prev?.archived || base !== (prev?.latest ?? null))
          throw new HttpError(409, "其他页面已修改此项目，请刷新后重试。");
        const row = metadata(
          id,
          prev?.name ?? name,
          revision,
          (prev?.count ?? 0) + 1,
          prev?.created ?? Date.now(),
        );
        await tx.objectStore("versions").add(revision, [id, row.count]);
        await projects.put(row);
        return { updated: row.updated };
      });
    },
    review: (id: string, change: ReviewChange) =>
      run("readwrite", async (tx) => {
        const { revisionId, key, checked } = reviewChangeSchema.parse(change);
        const row = await head(tx, id);
        if (row.latest !== revisionId) throw new HttpError(409, "另一窗口已切换版本，请刷新后再验收。");
        const items = new Set(row.checked);
        if (checked) items.add(key);
        else items.delete(key);
        row.checked = [...items];
        await tx.objectStore("projects").put(row);
        return row.checked;
      }),
    archive: (id: string, archived: boolean) =>
      run("readwrite", async (tx) => {
        const row = await head(tx, id, true);
        await tx.objectStore("projects").put({ ...row, archived: archived ? Date.now() : null });
      }),
    rename: (id: string, name: string) =>
      run("readwrite", async (tx) => {
        const row = await head(tx, id, true);
        await tx
          .objectStore("projects")
          .put({ ...row, ...renameSchema.parse({ name }), updated: Date.now() });
      }),
    state: (id: string) =>
      run("readonly", async (tx) => {
        await head(tx, id);
        const row = await tx.objectStore("states").get(id);
        return { state: row?.state ?? {}, version: row?.version ?? 0 };
      }),
    update: (id: string, input: StateUpdate) =>
      run("readwrite", async (tx) => {
        await head(tx, id);
        const states = tx.objectStore("states");
        const current = (await states.get(id)) ?? { state: {}, version: 0 };
        const next = nextState(
          current,
          { ...input, changes: changesSchema.parse(input.changes) },
          current.lastOperation,
        );
        if (current !== next) await states.put({ ...next, lastOperation: input.operationId }, id);
        return { version: next.version };
      }),
    backup: (id: string) =>
      run("readonly", async (tx) => {
        const { name, versions } = await history(tx, await head(tx, id));
        const data = await tx.objectStore("states").get(id);
        const doc: ProjectBackup = {
          format: "kite.project",
          version: 1,
          name,
          versions,
          state: data?.state ?? {},
        };
        enforceSize(doc);
        return doc;
      }),
    importCopy: async (input: ProjectBackup) => {
      enforceSize(input);
      const backup = backupSchema.parse(input);
      if (backup.versions.some((r) => r.output.type === "code")) {
        const { checkHTML } = await import("../lib/agent/code");
        for (const r of backup.versions) if (r.output.type === "code") checkHTML(r.output.html);
      }
      const id = crypto.randomUUID(),
        name = backup.name.slice(0, 55) + " · 副本";
      const copies = backup.versions.map((r) => ({ ...r, id: crypto.randomUUID() }));
      return run("readwrite", async (tx) => {
        await tx
          .objectStore("projects")
          .add(metadata(id, name, copies[copies.length - 1], copies.length, Date.now()));
        await tx.objectStore("states").add({ state: backup.state, version: 0 }, id);
        const versions = tx.objectStore("versions");
        for (const [i, r] of copies.entries()) await versions.add(r, [id, i + 1]);
        return { id, name };
      });
    },
  };
}
