import { useState, useMemo, useEffect } from "react";
import {
  Database,
  FileDown,
  CopyPlus,
  RefreshCw,
  Search,
  ChevronRight,
  ArrowUpRight,
  Files,
} from "lucide-react";
import type { Output } from "../../lib/domain/blueprint";
import type { Snapshot } from "../../lib/domain/protocol";
import { exportFile } from "../../lib/renderer/file";
import { api } from "../api";
import { loadSnapshot } from "../state";
import { type SaveStatus } from "../ui/Preview";
import { IconButton, Spinner, type Notify } from "../ui/common";
import { cells, readGroups, dataTitle, groupCSV, searchRows } from "./data";
import { fileSize } from "./release";

export default function DataPanel({
  projectId,
  name,
  output,
  status,
  version,
  notify,
  showPreview,
  locked,
}: {
  projectId: string;
  name: string;
  output: Output;
  status: SaveStatus;
  version: number;
  notify: Notify;
  showPreview: () => void;
  locked: boolean;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [refresh, setRefresh] = useState(0);
  const [current, setCurrent] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(20);
  useEffect(() => {
    let closed = false;
    if (status === "saving") return;
    setReading(true);
    loadSnapshot(projectId)
      .then((data) => {
        if (!closed) {
          setSnapshot(data);
          setError("");
        }
      })
      .catch((e: Error) => {
        if (!closed) setError(e.message);
      })
      .finally(() => {
        if (!closed) setReading(false);
      });
    return () => {
      closed = true;
    };
  }, [projectId, status, version, refresh]);
  const groups = useMemo(() => (snapshot ? readGroups(snapshot.state, output) : []), [snapshot, output]);
  const group = groups.find((g) => g.id === current) ?? groups[0];
  const rows = useMemo(() => (group ? searchRows(group, filter) : []), [group, filter]);
  const blocked =
    locked || !!error || !snapshot || busy || reading || status !== "saved" || snapshot.version < version;
  const all = useMemo(() => JSON.stringify(snapshot?.state ?? {}), [snapshot]);
  const table =
    group?.array &&
    rows.length > 0 &&
    rows.every((r) => r !== null && typeof r === "object" && !Array.isArray(r));
  async function copy(fresh: boolean) {
    if (busy || blocked) return;
    setBusy(true);
    try {
      const doc = await api.backup(projectId);
      if (fresh) doc.state = {};
      const next = await api.importCopy(doc);
      notify(fresh ? "已创建使用初始数据的副本" : "已复制项目和当前数据", {
        actionText: "打开副本",
        action: () => {
          location.hash = "#/p/" + next.id;
        },
      });
    } catch (e) {
      notify((e as Error).message, { error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="lab-panel">
      <div className="lab-heading">
        <h3>应用数据</h3>
        <IconButton
          label="刷新应用数据"
          disabled={reading || status === "saving"}
          onClick={() => setRefresh(refresh + 1)}
        >
          {reading ? <Spinner size={15} /> : <RefreshCw />}
        </IconButton>
      </div>
      <p className="lab-hint">这里显示当前项目保存在本机的内容。可以在预览里修改，保存后会自动更新。</p>
      {error && (
        <div role="alert" className="audit-issue">
          {error}
        </div>
      )}
      {status !== "saved" && (
        <button className="audit-issue" onClick={showPreview}>
          {status === "saving"
            ? "正在保存，请稍候"
            : status === "outdated"
              ? "另一窗口已更新，回到预览同步"
              : "有数据尚未保存，回到预览重试"}
          <ArrowUpRight size={14} />
        </button>
      )}
      {snapshot && (
        <>
          <div className="data-stats">
            <Database size={17} />
            <strong>{groups.length} 组数据</strong>
            <span>
              {new TextEncoder().encode(all).length < 1024
                ? new TextEncoder().encode(all).length + " B"
                : fileSize(all)}{" "}
              · 本机
            </span>
          </div>
          {group ? (
            <section className="data-items">
              <select
                aria-label="数据分组"
                value={group.id}
                onChange={(e) => {
                  setCurrent(e.target.value);
                  setFilter("");
                  setLimit(20);
                }}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label.slice(0, 100)}（{g.rows.length}）
                  </option>
                ))}
              </select>
              <label className="data-search">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="搜索本组数据"
                  value={filter}
                  placeholder="搜索本组数据"
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setLimit(20);
                  }}
                />
              </label>
              <div className="data-csv">
                <span>
                  {rows.length} 条{filter.trim() ? "匹配" : "记录"}
                </span>
                {table && (
                  <button
                    disabled={blocked}
                    onClick={() => {
                      try {
                        exportFile(
                          groupCSV(group, rows),
                          name + "-" + group.label.slice(0, 60) + ".csv",
                          "text/csv;charset=utf-8",
                        );
                      } catch (e) {
                        notify((e as Error).message, { error: true });
                      }
                    }}
                  >
                    <FileDown size={14} />
                    导出{filter.trim() ? "筛选结果" : "本组"} CSV
                  </button>
                )}
              </div>
              <div className="data-rows" key={group.id + ":" + filter + ":" + snapshot.version}>
                {rows.slice(0, limit).map((row, i) => (
                  <details key={i}>
                    <summary>
                      <ChevronRight size={14} />
                      <span>{dataTitle(row, i)}</span>
                    </summary>
                    <dl>
                      {cells(row, group.fields)
                        .slice(0, 100)
                        .map((cell) => (
                          <div key={cell.key}>
                            <dt>{cell.label}</dt>
                            <dd>
                              {cell.text.length > 1600
                                ? cell.text.slice(0, 1600) + "…（导出查看全文）"
                                : cell.text || "—"}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </details>
                ))}
              </div>
              {!rows.length && (
                <p className="lab-hint">{filter ? "没有匹配的内容" : "这一组还没有记录"}</p>
              )}
              {limit < rows.length && (
                <button className="plain" onClick={() => setLimit((n) => n + 20)}>
                  显示更多
                </button>
              )}
              <button
                className="secondary lab-full"
                disabled={blocked}
                onClick={() => exportFile(all, name + "-数据.json", "application/json;charset=utf-8")}
              >
                <FileDown size={15} />
                导出全部数据 JSON
              </button>
              <small>只含应用数据，不含源码和对话。文件可能包含私人记录，请妥善保管。</small>
            </section>
          ) : (
            <div className="data-empty">
              <Files size={21} />
              <b>还没有保存的记录</b>
              <p>在预览里完成一次操作，再来查看。</p>
              <button className="plain" onClick={showPreview}>
                去试用
                <ArrowUpRight size={14} />
              </button>
            </div>
          )}
          <div className="branch-project">
            <h4>另存项目</h4>
            <p className="lab-hint">
              副本保留全部版本，之后的改动彼此独立。使用初始数据时，仍保留内置示例和创建时导入的表格。
            </p>
            <div>
              <button className="secondary" disabled={blocked} onClick={() => copy(false)}>
                <CopyPlus size={15} />
                带当前数据
              </button>
              <button className="secondary" disabled={blocked} onClick={() => copy(true)}>
                用初始数据
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
