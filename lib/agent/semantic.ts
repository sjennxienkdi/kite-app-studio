import type { Scores } from "../domain/blueprint";

let worker: Worker | undefined;
let warmed = false;
let serial = 0;
const requests = new Map<number, (scores: Scores | null) => void>();
let idle: ReturnType<typeof setTimeout> | undefined;

function release() {
  worker?.terminate();
  worker = undefined;
  warmed = false;
  for (const done of requests.values()) done(null);
  requests.clear();
}

function request(text: string, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.resolve(null);
  if (!worker) {
    try {
      worker = new Worker("/model/worker.mjs", { type: "module", name: "Kite BGE" });
      worker.onmessage = ({ data }) => {
        if (data.error) {
          release();
          return;
        }
        warmed = true;
        requests.get(data.id)?.(data.scores ?? null);
      };
      worker.onerror = release;
    } catch {
      return Promise.resolve(null);
    }
  }
  clearTimeout(idle);
  idle = setTimeout(release, 180000);
  const id = ++serial;
  return new Promise<Scores | null>((resolve) => {
    const finish = (scores: Scores | null) => {
      requests.delete(id);
      signal?.removeEventListener("abort", stop);
      clearTimeout(timer);
      resolve(scores);
    };
    const stop = () => finish(null);
    const timer = setTimeout(stop, text ? 9000 : 30000);
    signal?.addEventListener("abort", stop, { once: true });
    requests.set(id, finish);
    worker!.postMessage({ id, text });
  });
}

export function warmModel() {
  if (!worker && !warmed && typeof Worker !== "undefined") void request("");
}

export async function infer(prompt: string, signal: AbortSignal) {
  const text = prompt
    .trim()
    .replace(/^(请|想要|我想|帮我|给我|麻烦|创建|开发|生成|设计|制作|做|一个|一款|一个能|\s)+/, "");
  const result = await request(text.slice(0, 120) || prompt, signal);
  signal.throwIfAborted();
  return result;
}
