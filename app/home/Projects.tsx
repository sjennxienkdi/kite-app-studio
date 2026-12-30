import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  Clock3,
  Download,
  FileCode2,
  FolderOpen,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { IconButton, Modal, Spinner } from "../ui/common";
import type { Summary } from "../../server/store";
import { api } from "../api";
import { backupLimit, backupSchema, type ProjectBackup } from "../../lib/domain/protocol";
import { exportFile } from "../../lib/renderer/file";

export function formatTime(t: number) {
  const d = new Date(t);
  const diff = Date.now() - t;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
export type ProjectChange = { id: string; name?: string; archived?: boolean };
export function Projects({
  onClose,
  onOpen,
  onCreate,
  onChange,
}: {
  onClose: () => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onChange: (change: ProjectChange) => void;
}) {
  const [items, setItems] = useState<Summary[] | null>(null);
  const [query, setQuery] = useState("");
  const [trash, setTrash] = useState(false);
  const [edit, setEdit] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<ProjectBackup>();
  async function load() {
    try {
      setItems(await api.list());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const results = (items ?? []).filter(
    (x) =>
      !!x.archived === trash &&
      (x.name + " " + x.request).toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function change(action: () => Promise<unknown>, text: string, event: ProjectChange) {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      await action();
      onChange(event);
      setMessage(text);
      setEdit("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function backup(id: string) {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const doc = await api.backup(id);
      exportFile(JSON.stringify(doc), doc.name + ".kite.json", "application/json;charset=utf-8");
      setMessage("备份包含需求、源码和应用数据，请妥善保管。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function inspectFile(selected: File | undefined) {
    if (!selected) return;
    if (file.current) file.current.value = "";
    setLoading(true);
    setError("");
    setMessage("");
    try {
      if (selected.size > backupLimit) throw new Error("备份文件不能超过 20 MB。");
      const parsed = backupSchema.safeParse(JSON.parse((await selected.text()).replace(/^\uFEFF/, "")));
      if (!parsed.success) throw new SyntaxError();
      setPending(parsed.data);
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "文件格式有误，请选择从 Kite 导出的 .kite.json 备份。"
          : (e as Error).message,
      );
    } finally {
      setLoading(false);
    }
  }
  async function importCopy() {
    if (!pending || loading) return;
    setLoading(true);
    setError("");
    try {
      const copy = await api.importCopy(pending);
      setPending(undefined);
      setQuery("");
      setEdit("");
      setTrash(false);
      setMessage("已导入「" + copy.name + "」，原项目保持不变。");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  if (pending)
    return (
      <Modal
        title="导入项目备份"
        onClose={() => {
          if (!loading) {
            setPending(undefined);
            setError("");
          }
        }}
      >
        <div className="modal-body import-copy">
          <h3>{pending.name}</h3>
          <p>
            {pending.versions.length} 个版本 · {Object.keys(pending.state).length} 项存储数据
          </p>
          <p>备份将另存为独立副本。打开项目会在预览沙盒内运行其中的代码，请仅导入可信来源的备份。</p>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="modal-actions">
          <button
            className="plain"
            disabled={loading}
            onClick={() => {
              setPending(undefined);
              setError("");
            }}
          >
            取消
          </button>
          <button className="primary" disabled={loading} onClick={importCopy}>
            {loading ? <Spinner /> : <Upload size={16} />}导入为副本
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title="我的项目" onClose={onClose} className="projects-dialog">
      <div className="project-search">
        <label>
          <Search size={18} />
          <input
            type="search"
            value={query}
            placeholder="搜索项目名称或需求"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setTrash((x) => !x);
            setMessage("");
            setEdit("");
            setQuery("");
          }}
        >
          {trash ? <FolderOpen size={16} /> : <Archive size={16} />}
          {trash ? "全部项目" : "回收站"}
        </button>
      </div>
      <div className="modal-body">
        {error ? (
          <p role="alert" className="inline-error">
            {error} <button onClick={load}>重新加载</button>
          </p>
        ) : (
          message && (
            <p className="small-info" role="status">
              {message}
            </p>
          )
        )}
        {items === null && !error ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : !results.length && !error ? (
          <div className="empty">
            {trash ? <Archive /> : <FolderOpen />}
            <h3>{query ? "没有匹配的项目" : trash ? "回收站是空的" : "还没有项目"}</h3>
            {!query && !trash && (
              <>
                <p>生成第一个应用后，就能在这里找到它。</p>
                <button className="primary" onClick={onCreate}>
                  开始创建
                </button>
              </>
            )}
          </div>
        ) : (
          results.map((item) => (
            <div className="project-row" key={item.id}>
              <span className="project-symbol">
                <FileCode2 size={23} />
              </span>
              {edit === item.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim())
                      void change(() => api.rename(item.id, name.trim()), "名称已更新", {
                        id: item.id,
                        name: name.trim(),
                      });
                  }}
                >
                  <input
                    value={name}
                    maxLength={60}
                    required
                    autoFocus
                    onChange={(e) => setName(e.target.value)}
                    aria-label="项目名称"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setEdit("");
                      }
                    }}
                  />
                  <IconButton label="保存名称" type="submit" disabled={!name.trim() || loading}>
                    <Check />
                  </IconButton>
                  <IconButton label="取消重命名" onClick={() => setEdit("")}>
                    <X />
                  </IconButton>
                </form>
              ) : (
                <>
                  <button className="project-open" disabled={trash} onClick={() => onOpen(item.id)}>
                    <strong>{item.name}</strong>
                    <span>
                      <Clock3 size={13} />
                      {formatTime(item.updated)}　·　{item.count} 个版本
                    </span>
                  </button>
                  {!trash && (
                    <>
                      <IconButton
                        label={"重命名 " + item.name}
                        disabled={loading}
                        onClick={() => {
                          setEdit(item.id);
                          setName(item.name);
                        }}
                      >
                        <Pencil />
                      </IconButton>
                      <IconButton
                        label={"下载备份 " + item.name}
                        disabled={loading}
                        onClick={() => void backup(item.id)}
                      >
                        <Download />
                      </IconButton>
                    </>
                  )}
                  <IconButton
                    label={(trash ? "恢复项目 " : "移入回收站 ") + item.name}
                    disabled={loading}
                    onClick={() =>
                      void change(
                        () => api.archive(item.id, !trash),
                        trash ? "已恢复到全部项目" : "已移入回收站，可随时恢复。",
                        { id: item.id, archived: !trash },
                      )
                    }
                  >
                    {trash ? <RotateCcw /> : <Trash2 />}
                  </IconButton>
                </>
              )}
            </div>
          ))
        )}
      </div>
      {!trash && (
        <div className="project-backup">
          <span>项目备份包含所有版本和已保存的应用数据</span>
          <input
            ref={file}
            hidden
            type="file"
            accept=".json,application/json"
            onChange={(e) => void inspectFile(e.target.files?.[0])}
          />
          <button
            className="secondary"
            disabled={loading || !!edit}
            onClick={() => file.current?.click()}
          >
            <Upload size={16} />
            导入备份
          </button>
        </div>
      )}
    </Modal>
  );
}
