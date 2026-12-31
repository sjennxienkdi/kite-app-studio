import { type StorageState } from "../domain/blueprint";
import { readFault, type FaultKind } from "./diagnostics";
import { safeJSON } from "./build";
import bridge from "./bridge.js?raw";
import editor from "./visual-bridge.js?raw";
import { inlineArt } from "./index";

const csp =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob: data:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; worker-src 'none'";
// allow-forms enables validation and local submit handlers. CSP form-action
// 'none' still prevents a document from submitting to a remote endpoint.
export const previewPolicy = "allow-scripts allow-forms";

export type FrameEvent = {
  kite: string;
  type:
    | "write"
    | "clear"
    | "problem"
    | "console"
    | "quota"
    | "link"
    | "ready"
    | "file"
    | "pick"
    | "unpick"
    | "audit";
  audit?: unknown;
  picked?: unknown;
  key?: string;
  value?: string | null;
  message?: string;
  kind?: FaultKind;
  stack?: string;
  rendered?: boolean;
  viewport?: number;
  contentWidth?: number;
  brokenImages?: number;
  file?: Blob;
  filename?: string;
};
export function wrap(
  html: string,
  token: string,
  state: StorageState,
  checkOnly = false,
  visual = false,
) {
  const prelude = bridge
    .replace("__TOKEN__", () => safeJSON(token))
    .replace("__CHECK__", () => String(checkOnly))
    .replace("__SEED__", () => safeJSON(state));
  const selector = visual && !checkOnly ? editor.replace("__TOKEN__", () => safeJSON(token)) : "";
  return (
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><script>${prelude}</script>\n` +
    (selector ? "<script>" + selector + "</script>\n" : "") +
    html.replace(/^\s*<!doctype html[^>]*>/i, "")
  );
}

export type InterfaceAudit = { forms: number; controls: number; missingSubmit: number };
export function readAudit(data: unknown): InterfaceAudit | undefined {
  if (!data || typeof data !== "object") return;
  const { forms, controls, missingSubmit } = data as InterfaceAudit;
  if (
    ![forms, controls, missingSubmit].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1000) ||
    missingSubmit > forms
  )
    return;
  return { forms, controls, missingSubmit };
}
export interface Measurement {
  viewport: number;
  contentWidth: number;
  brokenImages: number;
  audit?: InterfaceAudit;
}
export async function probe(
  html: string,
  signal: AbortSignal,
  seed: StorageState = {},
  size = { width: 900, height: 700 },
): Promise<Measurement> {
  const token = crypto.randomUUID();
  const src = wrap(await inlineArt(html), token, seed, true);
  signal.throwIfAborted();
  return new Promise<Measurement>((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts", "allow-forms");
    frame.title = "应用启动检查";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:-10000px;top:0;border:0;opacity:0;pointer-events:none";
    frame.style.width = size.width + "px";
    frame.style.height = size.height + "px";
    frame.inert = true;
    const abort = () => finish(signal.reason);
    function finish(error?: unknown, measurement?: Measurement) {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", abort);
      frame.remove();
      if (error || !measurement) reject(error ?? new Error("无法测量页面。"));
      else resolve(measurement);
    }
    function receive(ev: MessageEvent<FrameEvent>) {
      if (ev.source !== frame.contentWindow || ev.data?.kite !== token || ev.origin !== "null") return;
      const fault = readFault(ev.data);
      if (fault)
        return finish(
          new Error(
            "初始化异常 · " + fault.message + (fault.stack ? "\n" + fault.stack.slice(0, 200) : ""),
          ),
        );
      if (ev.data.type === "ready") {
        const { rendered, viewport, contentWidth, brokenImages } = ev.data;
        if (!rendered) return finish(new Error("应用没有显示可见内容。"));
        if (
          typeof viewport !== "number" ||
          typeof contentWidth !== "number" ||
          typeof brokenImages !== "number" ||
          ![viewport, contentWidth, brokenImages].every(
            (x) => Number.isSafeInteger(x) && x >= 0 && x <= 100_000_000,
          ) ||
          !viewport ||
          viewport > size.width + 1 ||
          contentWidth < viewport
        )
          return finish(new Error("未获得有效的页面布局尺寸。"));
        finish(undefined, { viewport, contentWidth, brokenImages, audit: readAudit(ev.data.audit) });
      }
    }
    const timeout = setTimeout(() => finish(new Error("应用启动超时。")), 8000);
    window.addEventListener("message", receive);
    signal.addEventListener("abort", abort, { once: true });
    frame.srcdoc = src;
    document.body.append(frame);
  });
}
