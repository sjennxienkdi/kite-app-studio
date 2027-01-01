import type { StorageState } from "./blueprint";
import { HttpError, storageSchema, type Snapshot, type StateUpdate } from "./protocol";

// Both storage backends run this inside their own atomic transaction.
export function nextState(
  current: Snapshot,
  input: StateUpdate,
  lastOperation?: string | null,
): Snapshot {
  const state: StorageState = Object.assign(Object.create(null), input.clear ? {} : current.state);
  for (const [name, value] of Object.entries(input.changes)) {
    if (value === null) delete state[name];
    else state[name] = value;
  }
  const parsed = storageSchema.safeParse(state);
  if (!parsed.success) throw new HttpError(400, "应用数据超过 2 MB 或格式不正确，本次更改未保存。");
  const unchanged = JSON.stringify(parsed.data) === JSON.stringify(current.state);
  if (current.version !== input.base) {
    // Retrying an acknowledged write is safe. A stale frame submitting an
    // identical value still needs to reload before its next change.
    const retry =
      unchanged &&
      input.base + 1 === current.version &&
      input.operationId &&
      lastOperation === input.operationId;
    if (!retry) throw new HttpError(409, "另一窗口已修改数据，本次操作未保存。请载入最新数据后重试。");
  }
  return unchanged ? current : { state: parsed.data, version: current.version + 1 };
}
