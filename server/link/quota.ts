import { DatabaseSync } from "node:sqlite";
import { createHmac, randomBytes } from "node:crypto";
import { limits } from "./policy";

export function usage(db: DatabaseSync, now = Date.now()) {
  const row = db
    .prepare("SELECT count(*) AS total,count(*) FILTER (WHERE stamp>?) AS today FROM attempts")
    .get(now - limits.dayMs)!;
  return { total: Number(row.total), today: Number(row.today) };
}

// Only counters, timestamps and keyed network identifiers live here. No content or project DB.
export class Quota {
  private db: DatabaseSync;
  private salt: Uint8Array;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS attempts (stamp INTEGER NOT NULL, bucket BLOB NOT NULL); CREATE TABLE IF NOT EXISTS salt (id INTEGER PRIMARY KEY, value BLOB NOT NULL)",
    );
    this.db.prepare("INSERT OR IGNORE INTO salt VALUES(1,?)").run(randomBytes(32));
    this.salt = this.db.prepare("SELECT value FROM salt WHERE id=1").get()!.value as Uint8Array;
  }
  usage(now = Date.now()) {
    return usage(this.db, now);
  }
  full(now = Date.now()) {
    const { today, total } = this.usage(now);
    return total >= limits.total || today >= limits.daily;
  }
  take(visitor: string, now = Date.now()): "limited" | "exhausted" | undefined {
    const bucket = createHmac("sha256", this.salt).update(visitor).digest();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      let error: "limited" | "exhausted" | undefined;
      if (this.full(now)) error = "exhausted";
      else if (
        Number(
          this.db
            .prepare("SELECT count(*) AS n FROM attempts WHERE stamp>? AND bucket=?")
            .get(now - limits.dayMs, bucket)!.n,
        ) >= limits.perAddress
      )
        error = "limited";
      else this.db.prepare("INSERT INTO attempts VALUES(?,?)").run(now, bucket);
      this.db.exec("COMMIT");
      return error;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  close() {
    this.db.close();
  }
}
