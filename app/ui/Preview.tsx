import { useEffect, useRef, useState, type RefObject } from "react";
import {
  previewPolicy,
  wrap,
  readAudit,
  type InterfaceAudit,
  type FrameEvent,
} from "../../lib/renderer/sandbox";
import { readFault, type ConsoleEntry } from "../../lib/renderer/diagnostics";
import { exportFile, inlineArt } from "../../lib/renderer";
import { previewFile, type PreviewFile } from "../../lib/renderer/file";
import { APIError } from "../api";
import type { Patch } from "../../lib/domain/protocol";
import { createWriter, loadSnapshot } from "../state";
import { Spinner } from "./common";
import type { StorageState } from "../../lib/domain/blueprint";
import { pickedElementSchema, type PickedElement } from "../../lib/domain/visual";

interface Props {
  html: string;
  projectId?: string;
  snapshot?: StorageState;
  label: string;
  reload?: number;
  onProblem?: (message: string) => void;
  onConsole?: (entry: ConsoleEntry) => void;
  onAudit?: (audit: InterfaceAudit | undefined) => void;
  onSaved?: (version: number) => void;
  onReady?: (ready: boolean) => void;
  onStatus?: (status: SaveStatus) => void;
  onToast?: (text: string) => void;
  beforeSwitch?: RefObject<(() => Promise<void>) | null>;
  frozen?: boolean;
  visual?: {
    mode: "pick" | "interact";
    path?: string;
    css: string;
    copy: { path: string; before: string; after: string }[];
    select: (element: PickedElement | null) => void;
  };
}
export type SaveStatus = "saving" | "saved" | "error" | "outdated";

function blankPatch(): Patch {
  return { clear: false, changes: Object.create(null) };
}

export function Preview({
  html,
  projectId,
  snapshot,
  label,
  reload = 0,
  onProblem,
  onConsole,
  onAudit,
  onSaved,
  onReady,
  onStatus,
  onToast,
  beforeSwitch,
  frozen = false,
  visual,
}: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [stale, setStale] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [download, setDownload] = useState<PreviewFile>();
  useEffect(() => {
    if (!download) return;
    const expiry = window.setTimeout(() => setDownload(undefined), 30_000);
    return () => window.clearTimeout(expiry);
  }, [download]);
  const retrySave = useRef<() => void>(() => {});
  const editing = !!visual && !projectId;
  const syncVisual = useRef<(() => void) | null>(null);
  const handlers = useRef({ onProblem, onConsole, onStatus, onToast, onReady, visual, onAudit, onSaved });
  useEffect(() => {
    handlers.current = { onProblem, onConsole, onStatus, onToast, onReady, visual, onAudit, onSaved };
    if (editing) syncVisual.current?.();
  }, [onProblem, onConsole, onStatus, onToast, onReady, visual, editing, onAudit, onSaved]);
  useEffect(() => {
    const token = crypto.randomUUID();
    let closed = false,
      dirty = false,
      lastDownload = -Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    let patch = blankPatch();
    let writer: ReturnType<typeof createWriter> | undefined;
    let conflict = false,
      remoteVersion = 0;
    function checkRemote() {
      if (!writer || writer.busy || writer.version >= remoteVersion || closed || conflict) return;
      conflict = true;
      clearTimeout(timer);
      setStale(true);
      if (dirty || writer.failed)
        setSaveError("另一窗口已修改数据，本次操作未保存。请载入最新数据后重试。");
      handlers.current.onStatus?.("outdated");
    }
    const channel =
      projectId && typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("kite-state:" + projectId)
        : null;
    if (channel)
      channel.onmessage = (event) => {
        if (Number.isSafeInteger(event.data)) remoteVersion = Math.max(remoteVersion, event.data);
        checkRemote();
      };
    const el = frame.current!;
    if (editing)
      syncVisual.current = () => {
        const current = handlers.current.visual;
        if (!current || closed) return;
        el.contentWindow?.postMessage(
          {
            type: "visual",
            kite: token,
            mode: current.mode,
            path: current.path,
            css: current.css,
            copy: current.copy,
          },
          "*",
        );
      };
    setStale(false);
    setDownload(undefined);
    setSaveError("");
    setError("");
    setLoading(true);
    handlers.current.onReady?.(false);
    handlers.current.onAudit?.(undefined);

    function flush(keep = false) {
      clearTimeout(timer);
      if (!writer || conflict || (!dirty && !writer.failed)) return;
      const batch = patch;
      patch = blankPatch();
      dirty = false;
      if (!closed) handlers.current.onStatus?.("saving");
      const active = writer;
      void active
        .write(batch, keep)
        .then(() => {
          if (closed) return;
          channel?.postMessage(active.version);
          handlers.current.onSaved?.(active.version);
          checkRemote();
          if (conflict) return;
          setSaveError("");
          setStale(false);
          if (!dirty && !active.busy) handlers.current.onStatus?.("saved");
        })
        .catch((e: Error) => {
          if (closed) return;
          conflict = e instanceof APIError && e.status === 409;
          handlers.current.onStatus?.(conflict ? "outdated" : "error");
          if (conflict) setStale(true);
          setSaveError(e.message);
        });
    }
    retrySave.current = () => flush();
    if (beforeSwitch)
      beforeSwitch.current = async () => {
        if (!writer || closed) throw new Error("预览尚未就绪，请加载后再试。");
        do {
          checkRemote();
          if (conflict) throw new Error("另一窗口更新了数据，请先在预览中载入最新内容。");
          if (dirty || (writer.failed && !writer.busy)) flush();
          await writer.settle();
          checkRemote();
          if (conflict || closed) throw new Error("预览已变化，请先载入最新内容。");
        } while (dirty);
      };
    function receive(ev: MessageEvent<FrameEvent>) {
      if (closed || ev.source !== el.contentWindow || ev.data?.kite !== token || ev.origin !== "null")
        return;
      const { type, key, value, rendered } = ev.data;
      if ((type === "ready" || type === "audit") && projectId)
        handlers.current.onAudit?.(readAudit(ev.data.audit));
      if (editing && (type === "pick" || type === "unpick")) {
        const cfg = handlers.current.visual;
        if (cfg?.mode !== "pick") return;
        if (type === "unpick") return cfg.select(null);
        const result = pickedElementSchema.safeParse(ev.data.picked);
        if (result.success) cfg.select(result.data);
        else handlers.current.onToast?.("这个位置无法定位，请点选更外层的元素。");
        return;
      }
      if (type === "ready") {
        clearTimeout(loadTimer);
        syncVisual.current?.();
        setLoading(false);
        if (!rendered) handlers.current.onProblem?.("应用没有显示内容，请尝试修复。");
        else handlers.current.onReady?.(true);
      }
      if (type === "quota") {
        handlers.current.onToast?.("应用数据过大，本次更改未保存。");
      }
      if (type === "problem" || type === "console") {
        const fault = readFault(ev.data);
        if (fault) {
          if (handlers.current.onConsole) handlers.current.onConsole(fault);
          else handlers.current.onProblem?.(fault.message);
        }
        return;
      }
      if (type === "link") handlers.current.onToast?.("预览中已停用外部导航。");
      if (type === "file-error") handlers.current.onToast?.("下载文件已失效或超过 8 MB，请重新导出。");
      if (type === "file") {
        const request = previewFile(ev.data.file, ev.data.filename);
        if (!request) return handlers.current.onToast?.("仅支持 8 MB 以内的表格、文本、图片或模型文件。");
        if (performance.now() - lastDownload < 500) return;
        lastDownload = performance.now();
        if (ev.data.activated === true && navigator.userActivation?.isActive === true) {
          setDownload(undefined);
          exportFile(request.file, request.name, request.type);
        } else setDownload((pending) => pending ?? request);
        return;
      }
      if (!projectId || conflict) return;
      if (
        type === "write" &&
        typeof key === "string" &&
        key.length <= 300 &&
        (typeof value === "string" || value === null)
      )
        patch.changes[key] = value;
      else if (type === "clear") {
        patch = blankPatch();
        patch.clear = true;
      } else return;
      if (!dirty) {
        dirty = true;
        handlers.current.onStatus?.("saving");
        timer = setTimeout(() => flush(), 70);
      }
    }
    const lastSave = () => {
      if (dirty || (writer?.failed && !writer.busy)) flush(true);
    };
    const closing = (event: BeforeUnloadEvent) => {
      lastSave();
      if (!conflict && (writer?.busy || writer?.failed)) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const hidden = () => {
      if (document.hidden && dirty) lastSave();
    };
    const online = () => {
      if (writer?.failed && !writer.busy) flush();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("online", online);
    window.addEventListener("message", receive);
    window.addEventListener("pagehide", lastSave);
    window.addEventListener("beforeunload", closing);
    const state = projectId
      ? loadSnapshot(projectId)
      : Promise.resolve({ state: snapshot ?? {}, version: 0 });
    Promise.all([inlineArt(html), state])
      .then(([doc, seed]) => {
        if (closed) return;
        if (projectId) writer = createWriter(projectId, seed.version);
        handlers.current.onStatus?.("saved");
        checkRemote();
        el.srcdoc = wrap(doc, token, seed.state, false, editing);
        loadTimer = setTimeout(() => {
          if (!closed) {
            setLoading(false);
            setError("应用启动未完成，请检查代码或重新加载。");
            handlers.current.onProblem?.("应用启动未完成，请检查代码或重新加载。");
          }
        }, 11000);
      })
      .catch((e: Error) => {
        if (!closed) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      closed = true;
      syncVisual.current = null;
      if (beforeSwitch) beforeSwitch.current = null;
      if (dirty) flush(true);
      channel?.close();
      clearTimeout(loadTimer);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("online", online);
      window.removeEventListener("message", receive);
      window.removeEventListener("pagehide", lastSave);
      window.removeEventListener("beforeunload", closing);
    };
  }, [html, projectId, reload, attempt, snapshot, beforeSwitch, editing]);
  return (
    <div className="preview-boundary">
      {download && !loading && !stale && !saveError && !error && (
        <div className="file-confirm" role="status">
          <span title={download.name}>{download.name}</span>
          <button type="button" onClick={() => setDownload(undefined)}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              exportFile(download.file, download.name, download.type);
              setDownload(undefined);
            }}
          >
            确认下载
          </button>
        </div>
      )}
      {(stale || saveError) && (
        <div className="state-warning" role="alert">
          <span>{saveError || "另一窗口刚刚更新了数据，请先载入最新内容。"}</span>
          {stale ? (
            <button onClick={() => setAttempt((x) => x + 1)}>载入最新数据</button>
          ) : (
            <button onClick={() => retrySave.current()}>重新保存</button>
          )}
        </div>
      )}
      <iframe
        ref={frame}
        inert={frozen || stale || loading || !!error}
        sandbox={previewPolicy}
        title={label}
        referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'"
      />
      {(loading || error) && (
        <div className="preview-wait">
          {loading ? (
            <>
              <Spinner />
              正在加载预览
            </>
          ) : (
            <>
              {error}
              <button className="secondary" onClick={() => setAttempt((x) => x + 1)}>
                重试
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
