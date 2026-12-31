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
import { Modal, IconButton, Spinner, type Notify } from "../ui/common";
import { cells, readGroups, dataTitle, groupCSV, matchingIndexes, editGroup } from "./data";
import { fileSize } from "./release";

export default function DataPanel({
  projectId,
  name,
  output,
  status,
  version,
  notify,
  showPreview,
  onChange,
  locked,
}: {
  projectId: string;
  name: string;
  output: Output;
  status: SaveStatus;
  version: number;
  notify: Notify;
  showPreview: () => void;
  onChange: (base: number, changes: Record<string, string | null>) => Promise<number>;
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
  const [confirm, setConfirm] = useState<{ group: string; version: number; index?: number }>();
  const [undo, setUndo] = useState<{ version: number; key: string; value: string }>();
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
  const indexes = useMemo(() => (group ? matchingIndexes(group, filter) : []), [group, filter]);
  const rows = useMemo(() => indexes.map((i) => group.rows[i]), [indexes, group]);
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
  async function apply(restore = false) {
    if (
      !snapshot ||
      blocked ||
      (restore
        ? !undo || undo.version !== snapshot.version
        : !group || !confirm || confirm.group !== group.id || confirm.version !== snapshot.version)
    )
      return;
    setBusy(true);
    try {
      const changes = restore
        ? { [undo!.key]: undo!.value }
        : editGroup(snapshot.state, group, confirm?.index);
      const result = await onChange(snapshot.version, changes);
      const nextState = { ...snapshot.state };
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) delete nextState[key];
        else nextState[key] = value;
      }
      setSnapshot({ version: result, state: nextState });
      setUndo(
        restore ? undefined : { version: result, key: group.key, value: snapshot.state[group.key] },
      );
      setFilter("");
      setLimit(20);
      notify(
        restore
          ? "已撤销并重载预览"
          : confirm?.index !== undefined
            ? "已删除记录并重载预览"
            : group.array
              ? "已清空本组记录"
              : "已重置本组设置",
      );
    } catch (e) {
      notify((e as Error).message, { error: true });
      setRefresh((value) => value + 1);
    } finally {
      setConfirm(undefined);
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
          {undo && undo.version === snapshot.version && (
            <div className="data-undo" role="status">
              数据已更新
              <button disabled={blocked} onClick={() => void apply(true)}>
                撤销上一步
              </button>
            </div>
          )}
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
                {!group.protected && (
                  <button
                    className="data-danger"
                    disabled={blocked || (group.array && !group.rows.length)}
                    onClick={() => setConfirm({ group: group.id, version: snapshot.version })}
                  >
                    {group.array ? "清空本组" : "重置本组"}
                  </button>
                )}
              </div>
              {group.key.startsWith("kite:scene3d:") && group.protected && (
                <p className="data-scene-note">
                  部件与关节有关联，请在三维预览中调整或删除。用「导出 JSON」保存可重新载入的场景。
                </p>
              )}
              <div className="data-rows" key={group.id + ":" + filter + ":" + snapshot.version}>
                {rows.slice(0, limit).map((row, i) => (
                  <details key={i}>
                    <summary>
                      <ChevronRight size={14} />
                      <span>{dataTitle(row, indexes[i])}</span>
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
                    {group.array && !group.protected && (
                      <button
                        className="data-row-delete"
                        disabled={blocked}
                        onClick={() =>
                          setConfirm({ group: group.id, version: snapshot.version, index: indexes[i] })
                        }
                      >
                        删除这条记录
                      </button>
                    )}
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
          {confirm && (
            <Modal
              title={
                confirm.index !== undefined
                  ? "删除这条记录？"
                  : group?.array
                    ? "清空本组记录？"
                    : "重置这组设置？"
              }
              onClose={() => {
                if (!busy) setConfirm(undefined);
              }}
            >
              <div className="modal-body">
                {group && confirm.group === group.id && confirm.version === snapshot.version ? (
                  <>
                    <p>
                      {confirm.index !== undefined
                        ? "将删除「" + dataTitle(group.rows[confirm.index], confirm.index) + "」。"
                        : group.array
                          ? "将清空「" +
                            group.label +
                            "」中全部 " +
                            group.rows.length +
                            " 条记录，包括筛选之外的记录。"
                          : "将移除「" + group.label + "」的保存值，由应用恢复默认设置。"}
                    </p>
                    <p>预览将重新加载。版本恢复不会找回数据，建议先导出备份。</p>
                  </>
                ) : (
                  <p>本组数据已变化，请返回重新核对。</p>
                )}
              </div>
              <div className="modal-actions">
                <button className="plain" autoFocus disabled={busy} onClick={() => setConfirm(undefined)}>
                  取消
                </button>
                <button
                  className="primary data-confirm"
                  disabled={
                    blocked || confirm.group !== group?.id || confirm.version !== snapshot.version
                  }
                  onClick={() => void apply()}
                >
                  {busy ? (
                    <Spinner />
                  ) : confirm.index !== undefined ? (
                    "确认删除"
                  ) : group?.array ? (
                    "确认清空"
                  ) : (
                    "确认重置"
                  )}
                </button>
              </div>
            </Modal>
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
