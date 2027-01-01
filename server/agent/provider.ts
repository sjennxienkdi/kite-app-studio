import type { Provider } from "../config";
import { HttpError, type ModelRequest } from "../../lib/domain/protocol";
import { LIMITS } from "../../lib/domain/blueprint";
import { messages } from "./instructions";

export function upstreamError(code: number) {
  if (code === 401 || code === 403) return "模型鉴权失败，请核对服务端的 API 密钥。";
  if (code === 429) return "模型请求过于频繁，请稍后重试或切换模型。";
  if (code === 404) return "找不到所选模型或接口，请检查服务地址。";
  if (code === 400 || code === 413) return "模型未接受这次输入，请精简需求、附件或改用其他模型。";
  return "模型服务暂时无法响应（" + code + "），可以切换模型重试。";
}

function readChunk(s: string): { text?: string; end?: boolean; finished?: boolean } {
  if (s.trim() === "[DONE]") return { end: true };
  let frame;
  try {
    frame = JSON.parse(s);
  } catch {
    throw new HttpError(502, "模型流中断，旧版本已保留，请重试。");
  }
  if (frame?.error) throw new HttpError(502, "服务商未能完成生成，试试切换模型。");
  const ch = frame?.choices?.[0];
  if (ch?.finish_reason === "length")
    throw new HttpError(502, "模型输出达到长度限制。请把需求分成几步完成。");
  if (ch?.finish_reason === "content_filter") throw new HttpError(422, "模型未生成内容，请换一种描述。");
  // Deliberately discard private reasoning, usage and provider metadata.
  const text = ch?.delta?.content ?? ch?.message?.content;
  return { text: typeof text === "string" ? text : undefined, finished: ch?.finish_reason === "stop" };
}

export async function* parseStream(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "",
    finished = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      if (pending.length > 1_000_000) throw new HttpError(502, "模型单帧数据过大。");
      const lines = pending.split(/\r?\n/);
      pending = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        const chunk = readChunk(payload);
        if (chunk.end) return;
        if (chunk.finished) finished = true;
        if (chunk.text) yield chunk.text;
      }
      if (done) break;
    }
    if (!finished) throw new HttpError(502, "模型流意外中断，未保存不完整的版本。");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function* askProvider(
  config: Provider,
  req: ModelRequest,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  maxTokens?: number,
) {
  if (!config.models.includes(req.model)) throw new HttpError(400, "所选模型不可用，请重新选择。");
  const response = await fetcher(config.baseUrl + "/chat/completions", {
    method: "POST",
    signal,
    redirect: "error",
    headers: {
      "content-type": "application/json",
      ...(config.apiKey ? { Authorization: "Bearer " + config.apiKey } : {}),
    },
    body: JSON.stringify({
      model: req.model,
      stream: true,
      messages: messages(req),
      max_tokens: maxTokens,
    }),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new HttpError(502, upstreamError(response.status));
  }
  if (response.headers.get("content-type")?.includes("application/json")) {
    const frame = readChunk(await response.text());
    if (!frame.text) throw new HttpError(502, "模型未返回可用内容。");
    if (frame.text.length > LIMITS.html + 4000) throw new HttpError(502, "生成的代码过长。");
    yield frame.text;
    return;
  }
  let received = 0;
  for await (const text of parseStream(response.body)) {
    received += text.length;
    if (received > LIMITS.html + 4000) throw new HttpError(502, "生成的代码过长，请减少功能后重试。");
    yield text;
  }
  if (!received) throw new HttpError(502, "未收到代码，请切换模型或重试。");
}
