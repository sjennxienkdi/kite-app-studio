import type { Patch } from "../lib/domain/protocol";
import { api, APIError } from "./api";

// One queue per project, including brief periods when the preview is remounted.
// The version belongs to an individual frame, so stale views cannot adopt a
// newer frame's version just by waiting for its writes to finish.
const queues = new Map<string, Promise<void>>();

export async function loadSnapshot(id: string) {
  await queues.get(id)?.catch(() => {});
  return api.state(id);
}
export async function loadState(id: string) {
  return (await loadSnapshot(id)).state;
}

export function mergePatches(earlier: Patch | undefined, later: Patch): Patch {
  if (!earlier || later.clear) return later;
  return {
    clear: earlier.clear,
    changes: Object.assign(Object.create(null), earlier.changes, later.changes),
  };
}

export function createWriter(id: string, initial: number, send = api.update) {
  let version = initial;
  let unsaved: Patch | undefined;

  async function write(patch: Patch, keep = false) {
    const prior = queues.get(id);
    const task = (prior?.catch(() => {}) ?? Promise.resolve()).then(async () => {
      const batch = mergePatches(unsaved, patch);
      unsaved = batch;
      const input = { ...batch, base: version, operationId: crypto.randomUUID() };
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await send(id, input, keep && JSON.stringify(input).length < 15000);
          version = result.version;
          unsaved = undefined;
          return;
        } catch (e) {
          if ((e instanceof APIError && e.status < 500) || keep || attempt >= 2) throw e;
          await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        }
      }
    });
    queues.set(id, task);
    try {
      await task;
    } finally {
      if (queues.get(id) === task) queues.delete(id);
    }
  }
  return {
    write,
    // A version switch must not unmount the only frame holding pending data.
    // More writes can join the queue while an earlier one is in flight.
    async settle() {
      while (queues.has(id)) await queues.get(id);
      if (unsaved) throw new Error("仍有应用数据未保存，请在预览中重新保存。");
    },
    get busy() {
      return queues.has(id);
    },
    get version() {
      return version;
    },
    get failed() {
      return !!unsaved;
    },
  };
}
