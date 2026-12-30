import { type StorageState } from "../domain/blueprint";
import { safeJSON } from "./build";
import bridge from "./bridge.js?raw";
import { inlineArt } from "./index";

const csp =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob: data:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; worker-src 'none'";
// allow-forms enables validation and local submit handlers. CSP form-action
// 'none' still prevents a document from submitting to a remote endpoint.
export const previewPolicy = "allow-scripts allow-forms";
export type FrameEvent = {
  kite: string;
  type: "write" | "clear" | "problem" | "quota" | "link" | "ready" | "file";
  key?: string;
  value?: string | null;
  message?: string;
  rendered?: boolean;
  file?: Blob;
  filename?: string;
};
export function wrap(html: string, token: string, state: StorageState, checkOnly = false) {
  const prelude = bridge
    .replace("__TOKEN__", () => safeJSON(token))
    .replace("__CHECK__", () => String(checkOnly))
    .replace("__SEED__", () => safeJSON(state));
  return (
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><script>${prelude}</script>\n` +
    html.replace(/^\s*<!doctype html[^>]*>/i, "")
  );
}

export async function probe(html: string, signal: AbortSignal, seed: StorageState = {}): Promise<void> {
  const token = crypto.randomUUID();
  const src = wrap(await inlineArt(html), token, seed, true);
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts", "allow-forms");
    frame.title = "应用启动检查";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText =
      "position:fixed;left:-10000px;top:0;width:900px;height:700px;border:0;opacity:0;pointer-events:none";
    const abort = () => finish(signal.reason);
    function finish(error?: unknown) {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", abort);
      frame.remove();
      if (error) reject(error);
      else resolve();
    }
    function receive(ev: MessageEvent<FrameEvent>) {
      if (ev.source !== frame.contentWindow || ev.data?.kite !== token || ev.origin !== "null") return;
      if (ev.data.type === "problem")
        finish(new Error("初始化异常：" + String(ev.data.message).slice(0, 460)));
      if (ev.data.type === "ready")
        finish(ev.data.rendered ? undefined : new Error("应用没有显示可见内容。"));
    }
    const timeout = setTimeout(() => finish(new Error("应用启动超时。")), 8000);
    window.addEventListener("message", receive);
    signal.addEventListener("abort", abort, { once: true });
    frame.srcdoc = src;
    document.body.append(frame);
  });
}
