import { useState, useEffect } from "react";
import { browserDemo } from "../mode";
import {
  AlertTriangle,
  Check,
  CircleAlert,
  CircleCheck,
  ClipboardCopy,
  Download,
  FileCode2,
  LockKeyhole,
  Monitor,
  RotateCw,
  Smartphone,
} from "lucide-react";
import { Modal, Spinner, type Notify } from "../ui/common";
import type { SaveStatus } from "../ui/Preview";
import { checkHTML } from "../../lib/agent/code";
import { inlineArt, exportFile } from "../../lib/renderer";
import { probe } from "../../lib/renderer/sandbox";
import { contentReview, fileSize, layoutResult, screens, type CheckResult } from "./release";

type Report = { doc: string; size: string; warnings: string[]; screens: CheckResult[] };

async function inspect(html: string, signal: AbortSignal): Promise<Report> {
  checkHTML(html);
  const doc = await inlineArt(html);
  signal.throwIfAborted();
  const results = await Promise.all(
    screens.map(async (device) => {
      try {
        const measured = await probe(doc, signal, {}, device);
        return layoutResult(measured);
      } catch (e) {
        signal.throwIfAborted();
        return { level: "error" as const, detail: (e as Error).message.slice(0, 170) };
      }
    }),
  );
  return { doc, size: fileSize(doc), warnings: contentReview(doc), screens: results };
}
function StatusMark({ result }: { result?: CheckResult }) {
  if (!result) return <Spinner size={16} />;
  return result.level === "pass" ? (
    <CircleCheck size={17} />
  ) : result.level === "warning" ? (
    <AlertTriangle size={17} />
  ) : (
    <CircleAlert size={17} />
  );
}
export function ReleaseCheck({
  html,
  name,
  id,
  number,
  imported,
  runtime,
  consoleCount,
  ready,
  openConsole,
  status,
  notify,
  onClose,
  preview,
  source,
  revise,
}: {
  html: string;
  name: string;
  id: string;
  number: number;
  imported: number;
  runtime: string;
  consoleCount: number;
  ready: boolean;
  openConsole: () => void;
  status: SaveStatus;
  notify: Notify;
  onClose: () => void;
  preview: (mobile: boolean) => void;
  source: () => void;
  revise: (text: string) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const link = new URL("#/run/" + id, location.origin + "/").href;
  useEffect(() => {
    const ctrl = new AbortController();
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(18000)]);
    setReport(undefined);
    setError("");
    setConfirmed(false);
    void inspect(html, signal)
      .then((value) => {
        if (!ctrl.signal.aborted) setReport(value);
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setError(signal.aborted ? "检查超时，请重试。" : e.message);
      });
    return () => ctrl.abort();
  }, [html, attempt]);
  const waiting = !error && !report;
  const warnings = report?.warnings ?? [];
  const problems =
    report?.screens.flatMap((r, i) =>
      r.level === "pass" ? [] : [screens[i].name + " " + screens[i].width + " px · " + r.detail],
    ) ?? [];
  const blocked =
    !!error ||
    !ready ||
    !!runtime ||
    consoleCount > 0 ||
    report?.screens.some((r) => r.level === "error") ||
    status !== "saved";
  const caution = warnings.length > 0 || problems.length > 0 || imported > 0;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyError(false);
      setCopied(true);
    } catch {
      setCopyError(true);
    }
  }
  function download() {
    if (!report || blocked || (caution && !confirmed)) return;
    exportFile(report.doc, name + ".html");
    notify("已开始导出 v" + number + " 的独立 HTML");
    onClose();
  }
  const storage =
    status === "outdated"
      ? "其他窗口已更新数据，请先在预览里载入。"
      : status === "error"
        ? "请先重试保存预览数据。"
        : status === "saving"
          ? "正在保存预览数据…"
          : "";
  return (
    <Modal title="发布前检查" className="release-dialog" onClose={onClose}>
      <div className="modal-body">
        <div className="release-file">
          <span>
            <FileCode2 size={21} />
          </span>
          <div>
            <strong>{name}.html</strong>
            <small>
              v{number} · {report ? report.size + " · " : ""}单文件应用
            </small>
          </div>
          <button onClick={() => setAttempt((a) => a + 1)} disabled={waiting} aria-label="重新检查">
            <RotateCw size={14} />
            重新检查
          </button>
        </div>
        <div className="release-outcome" role="status">
          {waiting ? (
            <>
              <Spinner size={16} />
              正在两个独立沙盒中试运行…
            </>
          ) : blocked ? (
            <>
              <CircleAlert size={17} />
              有问题需要处理
            </>
          ) : caution ? (
            <>
              <AlertTriangle size={17} />
              导出前请核对提醒
            </>
          ) : (
            <>
              <CircleCheck size={17} />
              已通过启动与首屏布局检查
            </>
          )}
        </div>
        {error && (
          <div className="release-alert" role="alert">
            {error}
          </div>
        )}
        {!error && (
          <div className="device-results">
            {screens.map((d, i) => {
              const Icon = i === 0 ? Monitor : Smartphone;
              const result = report?.screens[i];
              return (
                <button
                  key={d.name}
                  onClick={() => preview(i === 1)}
                  className={result?.level}
                  aria-label={"打开" + d.name + "预览 · " + (result?.detail || "启动检查中")}
                >
                  <span>
                    <Icon size={16} />
                    {d.name}
                    <small>
                      {d.width} × {d.height}
                    </small>
                    <StatusMark result={result} />
                  </span>
                  <small>{result?.detail || "启动检查中…"}</small>
                  <b className="device-preview-link">打开{d.name}预览 ↗</b>
                </button>
              );
            })}
          </div>
        )}
        <button className={"release-runtime" + (consoleCount ? " failed" : "")} onClick={openConsole}>
          {consoleCount ? (
            <CircleAlert size={16} />
          ) : ready ? (
            <CircleCheck size={16} />
          ) : (
            <Spinner size={16} />
          )}
          <span>
            当前预览 ·{" "}
            {consoleCount
              ? consoleCount + " 条运行错误，请先修复或重载"
              : ready
                ? "未发现运行错误"
                : "等待启动"}
          </span>
          <b>打开 Console ↗</b>
        </button>
        <p className="check-scope">检查脚本启动、首屏宽度和本次预览的错误日志。请亲自试用关键操作。</p>
        {storage && (
          <div className="release-alert" role="alert">
            {storage}
          </div>
        )}
        {warnings.map((w) => (
          <div className="release-alert caution" key={w}>
            {w}
          </div>
        ))}
        <div className="release-context">
          <strong>哪些内容会被导出？</strong>
          <p>
            {imported
              ? "文件包含导入表格的 " + imported + " 条初始记录。"
              : "文件包含代码、示例及写入源码的初始数据。"}
            不含预览时填写的记录。独立运行时会离开工作台沙盒。
          </p>
          {!blocked && caution && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              我已核对以上内容，继续导出
            </label>
          )}
        </div>
        <div className="local-link">
          <div>
            <strong>
              <LockKeyhole size={14} />
              {browserDemo ? "仅当前浏览器可打开" : "仅本机试玩"}
            </strong>
            <small>
              {browserDemo
                ? "跨设备试玩请导出 HTML，迁移数据请导出项目备份"
                : "打开最新版本及其数据，需保持 Kite 运行"}
            </small>
          </div>
          <button className="secondary" onClick={copy}>
            {copied ? <Check size={15} /> : <ClipboardCopy size={15} />}
            {copied ? "已复制" : "复制链接"}
          </button>
        </div>
        {copyError && (
          <input
            readOnly
            aria-label={browserDemo ? "当前浏览器试玩链接" : "本机试玩链接"}
            value={link}
            autoFocus
            onFocus={(e) => e.target.select()}
          />
        )}
      </div>
      <div className="modal-actions">
        <button className="plain" onClick={() => preview(false)}>
          返回预览
        </button>
        {(error || runtime || consoleCount > 0 || problems.length > 0 || warnings.length > 0) && (
          <button className="secondary" onClick={source}>
            查看代码
          </button>
        )}
        {problems.length > 0 && !warnings.length && !runtime && (
          <button
            className="secondary"
            onClick={() => revise("请修复以下首屏问题，保留原有功能与数据。" + problems.join("。"))}
          >
            修改需求
          </button>
        )}
        <button
          className="primary"
          disabled={waiting || blocked || (caution && !confirmed)}
          onClick={download}
        >
          <Download size={16} />
          导出 HTML
        </button>
      </div>
    </Modal>
  );
}
