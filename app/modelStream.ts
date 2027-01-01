import type { StreamEvent } from "../lib/domain/protocol";
import type { TrialClient } from "./trial";

// The application-level done record is authoritative. Some proxies leave
// the HTTP stream open after the final record. A partial stream must fail.
export async function readModelStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onDelta: (text: string) => void,
  client?: Pick<TrialClient, "fail" | "next">,
  limits = { first: client ? 135_000 : 165_000, idle: client ? 75_000 : 90_000 },
) {
  signal.throwIfAborted();
  let reader = body.getReader();
  let segments = 1;
  const handoff = new AbortController();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let data = "",
    buf = "",
    finished = false,
    stalled = false;
  const cancel = () => {
    // Even a broken transport that never resolves cancellation must not block the UI.
    void reader.cancel().catch(() => {});
  };
  const timeout = () => {
    stalled = true;
    handoff.abort();
    cancel();
  };
  let clock = setTimeout(timeout, limits.first);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read().catch((e: unknown) => {
        signal.throwIfAborted();
        if (client && e instanceof TypeError) throw client.fail("offline");
        throw e;
      });
      signal.throwIfAborted();
      if (stalled) throw Error("模型输出中断时间过长，已停止等待。未保存不完整的版本，请重试。");
      buf += decoder.decode(value, { stream: !done });
      const lines = buf.split("\n");
      buf = done ? "" : (lines.pop() ?? "");
      let cursor: string | undefined;
      for (const line of lines) {
        if (!line.trim()) continue;
        if (finished || cursor) throw Error("模型返回了异常的结束标记。");
        const evt: StreamEvent | { type: "next"; cursor: string } = JSON.parse(line);
        if (evt.type === "next") {
          if (
            !client ||
            typeof evt.cursor !== "string" ||
            !/^[\w-]{32}$/.test(evt.cursor) ||
            ++segments > 16 ||
            buf.trim()
          )
            throw Error("无效的后续输出标记。");
          cursor = evt.cursor;
          continue;
        }
        if (evt.type === "error") {
          if (client && "code" in evt && typeof evt.code === "string") throw client.fail(evt.code);
          throw Error(evt.message);
        }
        if (evt.type === "done") {
          finished = true;
          continue;
        }
        if (evt.type !== "delta" || typeof evt.text !== "string") throw Error("模型响应格式无效。");
        if (!evt.text) continue;
        data += evt.text;
        clearTimeout(clock);
        clock = setTimeout(timeout, limits.idle);
        onDelta(data);
      }
      if (cursor && client) {
        decoder.decode();
        buf = "";
        // Don't extend the inactivity deadline for a transport-only marker.
        const more = await client
          .next(cursor, AbortSignal.any([signal, handoff.signal]))
          .catch((error: unknown) => {
            signal.throwIfAborted();
            if (stalled) throw Error("模型输出中断时间过长，已停止等待。未保存不完整的版本。");
            throw error;
          });
        reader.releaseLock();
        reader = more.getReader();
        signal.throwIfAborted();
        if (stalled) throw Error("模型输出中断时间过长，未保存不完整的版本。");
        continue;
      }
      if (finished) {
        if (buf.trim() || !data) throw Error("模型返回了异常的结束标记。");
        signal.throwIfAborted();
        return data;
      }
      if (done) throw Error("与模型的连接中断，未保存不完整的版本。");
    }
  } finally {
    clearTimeout(clock);
    signal.removeEventListener("abort", cancel);
    if (!finished) cancel();
    reader.releaseLock();
  }
}
