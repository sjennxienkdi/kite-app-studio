import { X, RefreshCw, ArrowUpRight } from "lucide-react";
import type { ConsoleEntry } from "../../lib/renderer/diagnostics";
import { kinds } from "../../lib/renderer/diagnostics";
import { IconButton } from "../ui/common";

export function ConsolePanel({
  entries,
  close,
  repair,
  reload,
  locked,
  local,
}: {
  entries: ConsoleEntry[];
  close: () => void;
  repair: () => void;
  reload: () => void;
  locked: boolean;
  local: boolean;
}) {
  return (
    <section className="console-panel" aria-label="预览运行日志">
      <div className="console-head">
        <strong>预览运行日志</strong>
        <span role="status">{entries.length ? entries.length + " 条错误" : "暂无错误"}</span>
        <IconButton label="重新加载预览并清空日志" onClick={reload} disabled={locked}>
          <RefreshCw size={14} />
        </IconButton>
        <IconButton label="关闭 Console" onClick={close}>
          <X size={15} />
        </IconButton>
      </div>
      {entries.length ? (
        <>
          <div className="console-list">
            {entries
              .slice()
              .reverse()
              .map((e, i) => (
                <details open={i === 0} key={e.kind + e.message + e.stack}>
                  <summary>
                    <span className="console-level">{kinds[e.kind]}</span>
                    {e.message}
                  </summary>
                  <pre>{e.stack || "该错误没有提供调用栈。"}</pre>
                </details>
              ))}
          </div>
          <div className="console-foot">
            <small>
              {local ? "切换到智能模式后可发送修复需求。" : "最近 3 条将填入草稿，发送前请核对敏感信息。"}
            </small>
            <button className="secondary" disabled={locked} onClick={repair}>
              带错误去修复
              <ArrowUpRight size={14} />
            </button>
          </div>
        </>
      ) : (
        <p className="console-empty">
          记录本次预览的脚本异常、异步异常和 console.error。重新加载后清空。
        </p>
      )}
    </section>
  );
}
