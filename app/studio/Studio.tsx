import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ArchiveRestore,
  Check,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CodeXml,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  History,
  Maximize2,
  MessageSquare,
  Minimize2,
  Monitor,
  PanelsTopLeft,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  SquareArrowOutUpRight,
  X,
} from "lucide-react";
import { Composer, modelName, type Prefs, type BuildInput } from "../ui/Composer";
import { IconButton, Logo, Modal, Spinner, type Notify } from "../ui/common";
import { Preview, type SaveStatus } from "../ui/Preview";
import { loadState } from "../state";
import { api } from "../api";
import { latest, type Blueprint, type Project, type Revision } from "../../lib/domain/blueprint";
import { compile, exportFile, inlineArt } from "../../lib/renderer";
import { probe } from "../../lib/renderer/sandbox";
import { checkHTML } from "../../lib/agent/code";
import { createRevision, type Progress } from "./agent";
import { Appearance } from "./Appearance";
import { BuildProgress, Duration, stepNames } from "./Progress";
import { formatTime, type ProjectChange } from "../home/Projects";
const CodePane = lazy(() => import("./CodePane"));

type Props = {
  id: string;
  prefs: Prefs;
  initial?: BuildInput;
  notify: Notify;
  onStarted: () => void;
  onProjects: () => void;
  onHelp: () => void;
  change?: ProjectChange;
  leaveGuard: RefObject<(() => boolean) | null>;
};
type Run = { start: number; input: BuildInput; progress: Progress };
type Failure = { input: BuildInput; reason: string; stopped: boolean };
const names = {
  bge: "BGE · 端侧生成",
  lite: "本地快速生成",
  manual: "手动编辑",
  model: "AI 生成",
  template: "灵感模板",
  restore: "历史版本",
  design: "外观调整",
};

function suggestions(revision?: Revision) {
  if (!revision) return [];
  const out = revision.output;
  if (out.type === "code") return ["优化手机布局", "添加深色模式", "优化页面排版"];
  const { plan } = out,
    primary = plan.sections[0];
  const visual = plan.look === "dark" ? "换成浅色模式" : "换成深色模式";
  if (primary.kind === "focus") return ["专注改为 45 分钟", "加一个待办清单", "换成海景背景"];
  if (primary.kind === "ledger") return ["预算设为 3000 元", "添加标签字段", visual];
  if (primary.kind === "tasks")
    return [
      primary.view === "board" ? "改成列表布局" : "改成看板布局",
      plan.sections.some((s) => s.kind === "focus") ? "添加日历" : "加一个番茄钟",
      primary.options.export ? visual : "开启 CSV 导出",
    ];
  if (primary.kind === "habit") return ["加一个番茄钟", "添加日记页面", visual];
  if (primary.kind === "gallery") return ["标题改为「漫游日记」", "切换成日落背景", "添加旅行计划"];
  if (primary.view === "special") return ["添加一个笔记页", "添加番茄钟", visual];
  return [
    visual,
    primary.options.export ? "改成卡片布局" : "开启 CSV 导出",
    primary.options.chart ? "新增负责人字段" : "添加统计图表",
  ];
}

function AgentTitle({ sub }: { sub?: string }) {
  return (
    <div className="agent-title">
      <img src="/kite.svg" alt="" />
      <strong>Kite</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}

export default function Studio({
  id,
  initial,
  prefs,
  notify,
  onStarted,
  onProjects,
  onHelp,
  change,
  leaveGuard,
}: Props) {
  const [project, setProject] = useState<Project>();
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [failure, setFailure] = useState<Failure>();
  const [draft, setDraft] = useState("");
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [small, setSmall] = useState(false);
  const [mobileChat, setMobileChat] = useState(false);
  const [mobileUpdate, setMobileUpdate] = useState(false);
  const [reload, setReload] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [runtime, setRuntime] = useState("");
  const [panel, setPanel] = useState<"history" | "name" | "design" | null>(null);
  const [name, setName] = useState("");
  const [dirty, setDirty] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [historyId, setHistoryId] = useState("");
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const log = useRef<HTMLDivElement>(null);
  const initialTask = useRef(initial);
  const beforeSwitch = useRef<(() => Promise<void>) | null>(null);
  const current = project && latest(project);
  const html = useMemo(() => (current ? compile(current.output) : ""), [current]);
  const busy = !!run || saving;
  const save = (p: Project) => {
    setProject(p);
    document.title = p.name + " · Kite";
  };
  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const p = await api.project(id);
      if (mounted.current) save(p);
    } catch (e) {
      if (mounted.current) setLoadError((e as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  };
  const dataPending = status === "error" || status === "saving";
  const outdated = status === "outdated";
  const blocked = dataPending || outdated;
  const guardLeave = dirty !== null || busy || dataPending;
  const locked = guardLeave || outdated;
  const canFix = prefs.model !== "local" && prefs.models.length > 0;
  const showPreview = () => {
    setMobileChat(false);
    setTab("preview");
  };
  const showCode = () => {
    setMobileChat(false);
    setTab("code");
  };
  const failInfo = useCallback((text: string) => notify(text, { error: true }), [notify]);

  async function commit(title: string, version: Revision) {
    if (current) {
      if (!beforeSwitch.current) throw new Error("请先等待预览加载完成。");
      await beforeSwitch.current();
      if (!mounted.current) return;
    }
    const { updated } = await api.commit({
      id,
      name: title,
      base: current?.id ?? null,
      revision: version,
    });
    if (!mounted.current) return;
    save({
      id,
      name: project?.name ?? title,
      created: project?.created ?? updated,
      updated,
      versions: [...(project?.versions ?? []), version],
    });
    showPreview();
    setMobileUpdate(true);
    setRuntime("");
    setHistoryId("");
    setPanel(null);
    setDirty(null);
    setEditError("");
    setFailure(undefined);
  }
  async function build(input: BuildInput) {
    if (abort.current || saving) return;
    if (blocked) {
      failInfo(outdated ? "请先载入最新数据。" : "请先等待应用数据保存成功。");
      showPreview();
      return;
    }
    if (dirty !== null) {
      failInfo("请先保存或取消源码编辑。");
      return;
    }
    const ctrl = new AbortController();
    abort.current = ctrl;
    const start = Date.now();
    const update = (progress: Progress) => {
      if (mounted.current && !ctrl.signal.aborted) setRun({ start, input, progress });
    };
    setFailure(undefined);
    setDraft("");
    setMobileUpdate(false);
    setTab("preview");
    setMobileChat(false);
    update({ step: "understand", detail: "正在读取需求" });
    try {
      const result = await createRevision({
        input,
        previous: current,
        projectId: id,
        models: prefs.models,
        signal: ctrl.signal,
        update,
      });
      ctrl.signal.throwIfAborted();
      update({ step: "save", name: result.name, detail: "保存源码和版本记录" });
      await commit(result.name, result.version);
    } catch (e) {
      if (!mounted.current) return;
      const stopped = ctrl.signal.aborted;
      setFailure({
        input,
        reason: stopped ? "已停止生成，已保存的版本不受影响。" : (e as Error).message,
        stopped,
      });
      setDraft((text) => text || input.prompt);
      setTab("preview");
      if (current) setMobileChat(true);
    } finally {
      if (mounted.current) setRun(null);
      abort.current = null;
    }
  }

  // Defer launch to avoid duplicate requests during React's strict-mode mount check.
  useEffect(() => {
    mounted.current = true;
    const task = setTimeout(() => {
      if (initialTask.current) {
        const input = initialTask.current;
        initialTask.current = undefined;
        onStarted();
        void build(input);
      } else void load();
    }, 0);
    return () => {
      mounted.current = false;
      clearTimeout(task);
      abort.current?.abort();
    };
  }, [id]);
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
    if (mobileChat) setMobileUpdate(false);
  }, [project?.versions.length, !!run, failure, mobileChat]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) setExpanded(false);
    };
    const guard = (e: BeforeUnloadEvent) => {
      if (guardLeave) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", guard);
    };
  }, [guardLeave]);
  useEffect(() => {
    if (change?.id !== id || !change.name) return;
    const name = change.name;
    setProject((p) => (p ? { ...p, name } : p));
    document.title = name + " · Kite";
  }, [change, id]);
  useEffect(() => {
    leaveGuard.current = () =>
      !guardLeave ||
      window.confirm(
        dataPending
          ? "应用数据尚未保存，离开可能丢失本次操作。确认离开吗？"
          : "离开工作台会中止生成或丢弃未保存的源码修改。确认离开吗？",
      );
    return () => {
      leaveGuard.current = null;
    };
  }, [leaveGuard, guardLeave, dataPending]);
  const retry = () => {
    if (failure && !blocked)
      void build({
        ...failure.input,
        prompt: draft.trim() || failure.input.prompt,
        model: prefs.model || failure.input.model,
      });
  };
  async function download() {
    if (!project || exporting) return;
    setExporting(true);
    try {
      exportFile(await inlineArt(html), project.name + ".html");
      notify("已导出独立 HTML，不含试用中填写的数据");
    } catch (e) {
      failInfo((e as Error).message);
    } finally {
      setExporting(false);
    }
  }
  async function saveSource() {
    if (dirty === null || busy || !project) return;
    if (blocked) {
      setEditError(
        outdated ? "请先在预览中载入最新数据，代码草稿将会保留。" : "请先在预览中确认应用数据已保存。",
      );
      return;
    }
    setSaving(true);
    setEditError("");
    try {
      checkHTML(dirty);
      await probe(dirty, AbortSignal.timeout(12000), await loadState(id));
      await commit(project.name, {
        id: crypto.randomUUID(),
        engine: "manual",
        request: "手动编辑 index.html",
        summary: "已保存手动修改，并通过应用启动检查。",
        created: Date.now(),
        output: { type: "code", html: dirty },
      });
      notify("已保存新版本");
    } catch (e) {
      setEditError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const versions = project?.versions ?? [];
  async function applyDesign(plan: Blueprint) {
    if (!project || locked) return;
    setSaving(true);
    try {
      const output = { type: "app" as const, plan };
      const updated = compile(output);
      checkHTML(updated);
      await probe(updated, AbortSignal.timeout(12000), await loadState(id));
      await commit(project.name, {
        id: crypto.randomUUID(),
        created: Date.now(),
        engine: "design",
        request: "调整外观与页面设置",
        summary: "已保存「" + plan.name + "」的新外观，原有记录和历史版本都已保留。",
        output,
      });
      notify("外观已保存为新版本");
    } finally {
      setSaving(false);
    }
  }
  const historyVersion = versions.find((v) => v.id === historyId);
  const historyIndex = versions.findIndex((v) => v.id === historyId);
  async function restore() {
    if (!historyVersion || !project || locked || historyVersion === current) return;
    setSaving(true);
    try {
      await commit(project.name, {
        ...historyVersion,
        id: crypto.randomUUID(),
        created: Date.now(),
        engine: "restore",
        modelName: undefined,
        request: "恢复到版本 " + (historyIndex + 1),
        summary: "已恢复旧版代码并保留应用数据，之后的版本仍可以在历史中找到。",
        notes: [],
      });
      notify("恢复成功，已另存为新版本");
    } catch (e) {
      failInfo((e as Error).message);
      setPanel(null);
    } finally {
      setSaving(false);
    }
  }
  function history(version?: Revision) {
    setHistoryId(version?.id ?? current?.id ?? "");
    setPanel("history");
  }
  function rename() {
    if (!project || locked) return;
    setName(project.name);
    setPanel("name");
  }
  async function submitName() {
    if (!name.trim() || !project) return;
    try {
      await api.rename(id, name.trim());
      save({ ...project, name: name.trim() });
      setPanel(null);
    } catch (e) {
      failInfo((e as Error).message);
      setPanel(null);
    }
  }
  function fix() {
    if (!runtime || !current || locked || !canFix) return;
    void build({
      model: prefs.model,
      prompt: "请修复预览中的运行错误，保留原功能。错误信息为 " + runtime,
      style: "auto",
    });
  }
  if (loading)
    return (
      <div className="waiting">
        <Spinner />
        读取项目中
      </div>
    );
  if (loadError)
    return (
      <div className="waiting">
        <CircleAlert />
        {loadError}
        <button className="secondary" onClick={load}>
          重试
        </button>
        <a href="#/">返回首页</a>
      </div>
    );

  return (
    <main className={"studio" + (expanded ? " expanded" : "") + (mobileChat ? " show-chat" : "")}>
      <header className="studio-top">
        <div className="breadcrumb">
          <Logo small />
          <span className="slash">/</span>
          <button title="重命名项目" disabled={!project || locked} className="file-name" onClick={rename}>
            <span>{project?.name || run?.progress.name || "新应用"}</span>
            {project && <Pencil size={14} />}
          </button>
          {project && (
            <span className={"save-state " + status}>
              {status === "saving" ? (
                <Spinner size={14} />
              ) : status !== "saved" ? (
                <CircleAlert size={15} />
              ) : (
                <CircleCheck size={15} />
              )}
              {status === "saving"
                ? "保存中"
                : status === "error"
                  ? "保存失败"
                  : status === "outdated"
                    ? "有新数据"
                    : "已保存"}
            </span>
          )}
        </div>
        <div className="top-controls">
          <IconButton label="我的项目" disabled={locked} onClick={onProjects}>
            <FolderOpen />
          </IconButton>
          {current?.output.type === "app" && (
            <button
              className="control design-control"
              aria-label="调整外观"
              title="调整外观"
              onClick={() => setPanel("design")}
              disabled={locked}
            >
              <Palette size={17} />
              <span>调整外观</span>
            </button>
          )}
          <button
            className="control"
            aria-label="版本历史"
            title="版本历史"
            onClick={() => history()}
            disabled={!project || locked}
          >
            <History size={17} />
            <span>版本历史</span>
          </button>
          <button
            className="primary export"
            aria-label="导出 HTML"
            onClick={download}
            disabled={!project || dirty !== null || exporting}
            title="导出 HTML"
          >
            {exporting ? <Spinner size={17} /> : <Download size={16} />}
            <span>导出 HTML</span>
          </button>
        </div>
      </header>
      <div className="mobile-tabs">
        <button aria-pressed={mobileChat} onClick={() => setMobileChat(true)}>
          <MessageSquare size={15} />
          对话
        </button>
        <button
          aria-pressed={!mobileChat && tab === "preview"}
          onClick={() => {
            setMobileChat(false);
            setTab("preview");
          }}
        >
          <PanelsTopLeft size={15} />
          预览
        </button>
        <button
          aria-pressed={!mobileChat && tab === "code"}
          disabled={!current && !run?.progress.source}
          onClick={() => {
            setMobileChat(false);
            setTab("code");
          }}
        >
          <CodeXml size={16} />
          代码
        </button>
      </div>
      <div className="studio-layout">
        <section className="chat">
          <div className="chat-top">
            <h2>
              <MessageSquare size={18} />
              对话
            </h2>
            <div>
              <IconButton label="使用指南" onClick={onHelp}>
                <CircleHelp />
              </IconButton>
              <IconButton
                label="创建新应用"
                onClick={() => {
                  location.hash = "#/";
                }}
              >
                <Plus />
              </IconButton>
            </div>
          </div>
          <div className="chat-log" ref={log}>
            {versions.map((v, index) => (
              <div key={v.id} className="exchange">
                <div className="prompt-bubble">{v.request}</div>
                <AgentTitle sub={v.modelName || names[v.engine]} />
                <p>{v.summary}</p>
                {v.notes?.map((note) => (
                  <p className="agent-note" key={note}>
                    {note}
                  </p>
                ))}
                <button
                  className={"version-card " + (current === v ? "current" : "")}
                  disabled={locked}
                  onClick={() => history(v)}
                >
                  <span className="version-glyph">
                    <FileCode2 size={19} />
                  </span>
                  <span className="version-info">
                    <strong>
                      {(v.output.type === "app" ? v.output.plan.name : project?.name) || "应用"}{" "}
                      <small>v{index + 1}</small>
                    </strong>
                    <small>
                      {current === v ? "当前版本" : "点击查看"} · {formatTime(v.created)}
                    </small>
                  </span>
                  {current === v ? <CircleCheck size={18} /> : <History size={17} />}
                </button>
              </div>
            ))}
            {run && (
              <div className="exchange">
                <div className="prompt-bubble">{run.input.prompt}</div>
                <AgentTitle sub={modelName(run.input.model)} />
                <div className="status-line">
                  <Spinner size={16} />
                  {stepNames[run.progress.step]}
                  <Duration start={run.start} />
                </div>
                <p className="agent-note">{run.progress.detail}</p>
                {run.progress.source && (
                  <button
                    className="code-progress"
                    onClick={() => {
                      setTab("code");
                      setMobileChat(false);
                    }}
                  >
                    <CodeXml size={16} />
                    index.html　{run.progress.source.length.toLocaleString()} 字符
                  </button>
                )}
              </div>
            )}
            {failure && (
              <div className="exchange">
                <div className="prompt-bubble">{failure.input.prompt}</div>
                <AgentTitle />
                <p className="agent-note" role="alert">
                  {failure.reason}
                </p>
                <button className="retry" onClick={retry} disabled={blocked || busy}>
                  <RotateCcw size={15} />
                  重新生成
                </button>
              </div>
            )}
          </div>
          <div className="chat-footer">
            {outdated || status === "error" ? (
              <button className="chat-attention" onClick={showPreview}>
                <CircleAlert size={16} />
                {outdated ? "另一窗口已有更新，去预览载入最新数据" : "数据未保存，去预览重试"}
              </button>
            ) : (
              dirty !== null && (
                <button className="chat-attention" onClick={showCode}>
                  <CodeXml size={16} />
                  返回代码，保存或取消修改
                </button>
              )
            )}
            {current && !locked && !failure && (
              <div className="suggestions">
                {suggestions(current).map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      setDraft(t);
                      document.querySelector<HTMLTextAreaElement>("#followup")?.focus();
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            <Composer
              studio
              prefs={{ ...prefs, style: failure?.input.style ?? "auto" }}
              draft={draft}
              setDraft={setDraft}
              running={!!run}
              onStop={run?.progress.step === "save" ? undefined : () => abort.current?.abort()}
              onSubmit={(input) => build({ ...input, sheet: failure?.input.sheet })}
              placeholder={
                dirty !== null
                  ? "保存或取消代码编辑后再继续"
                  : project
                    ? "告诉 Kite 你还想改什么…"
                    : "描述你想创建的应用…"
              }
              disabled={dirty !== null || saving}
              submitBlocked={blocked}
            />
            <div className="footnote">数据保存在本机 · Enter 发送</div>
          </div>
        </section>
        <section className="workspace">
          <div className="workbar">
            <div className="preview-tabs">
              <button aria-pressed={tab === "preview"} onClick={() => setTab("preview")}>
                <PanelsTopLeft size={16} />
                预览
              </button>
              <button
                aria-pressed={tab === "code"}
                disabled={!current && !run?.progress.source}
                onClick={() => setTab("code")}
              >
                <CodeXml size={17} />
                代码{dirty !== null && " *"}
              </button>
            </div>
            <div className="device-tabs">
              <IconButton
                label="桌面预览"
                aria-pressed={!small}
                onClick={() => {
                  setSmall(false);
                  setTab("preview");
                }}
              >
                <Monitor />
              </IconButton>
              <IconButton
                label="手机预览"
                aria-pressed={small}
                onClick={() => {
                  setSmall(true);
                  setTab("preview");
                }}
              >
                <Smartphone />
              </IconButton>
            </div>
            <div className="work-controls">
              <IconButton
                label="重新加载预览"
                disabled={!current || blocked || busy}
                onClick={() => {
                  setRuntime("");
                  setReload((x) => x + 1);
                  setTab("preview");
                }}
              >
                <RefreshCw />
              </IconButton>
              {current && (
                <a
                  href={"#/run/" + id}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="在新标签页打开"
                  title="在新标签页打开"
                  className="icon-btn"
                >
                  <ExternalLink size={16} />
                </a>
              )}
              <IconButton
                label={expanded ? "退出大屏" : "大屏预览"}
                onClick={() => setExpanded((x) => !x)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </IconButton>
            </div>
          </div>
          {current && mobileUpdate && tab === "preview" && !busy && !runtime && !blocked && (
            <div className={"mobile-update" + (current.notes?.length ? " has-note" : "")} role="status">
              <button className="update-detail" onClick={() => setMobileChat(true)}>
                <strong>v{versions.length}</strong>
                <span>{current.notes?.at(-1) || current.summary}</span>
                <small>详情</small>
              </button>
              <IconButton label="关闭版本提示" onClick={() => setMobileUpdate(false)}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {runtime && (
            <div className="inline-error studio-warning" role="alert">
              <span>预览出错 · {runtime}</span>
              {canFix && (
                <button onClick={fix} disabled={locked}>
                  让 AI 修复
                </button>
              )}
              {tab === "preview" && <button onClick={showCode}>查看代码</button>}
              {!canFix && versions.length > 1 && (
                <button onClick={() => history(versions.at(-2))} disabled={locked}>
                  查看上一版
                </button>
              )}
              <IconButton label="关闭提醒" onClick={() => setRuntime("")}>
                <X />
              </IconButton>
            </div>
          )}
          {editError && (
            <div role="alert" className="inline-error studio-warning">
              {editError}
            </div>
          )}
          {dirty !== null && tab === "preview" && (
            <button className="back-edit" onClick={() => setTab("code")}>
              当前预览为已保存版本，返回代码继续编辑
            </button>
          )}
          {run && current && (
            <div className="work-status">
              <Spinner size={15} />
              {run.progress.detail}
              <Duration start={run.start} />
              <button disabled={run.progress.step === "save"} onClick={() => abort.current?.abort()}>
                停止
              </button>
            </div>
          )}
          <div className="workbody">
            <div className={"frame-box" + (small ? " narrow" : "") + (tab === "code" ? " off" : "")}>
              {current ? (
                <Preview
                  label="应用预览"
                  projectId={id}
                  html={html}
                  reload={reload}
                  beforeSwitch={beforeSwitch}
                  frozen={saving || run?.progress.step === "save"}
                  onProblem={setRuntime}
                  onStatus={setStatus}
                  onToast={failInfo}
                />
              ) : run ? (
                <BuildProgress progress={run.progress} start={run.start} code={() => setTab("code")} />
              ) : (
                <div className="empty">
                  {failure && (
                    <>
                      <CircleAlert />
                      <h3>{failure.stopped ? "本次生成已停止" : "生成未完成"}</h3>
                      <p>{failure.reason}</p>
                      <button className="primary" onClick={retry}>
                        重新生成
                      </button>
                      <button className="change-input" onClick={() => setMobileChat(true)}>
                        修改需求
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {tab === "code" && (
              <Suspense
                fallback={
                  <div className="waiting">
                    <Spinner />
                    正在打开源码
                  </div>
                }
              >
                <CodePane
                  html={run?.progress.source ?? html}
                  pending={!!run}
                  draft={dirty}
                  onDraft={(v) => {
                    if (!busy) setDirty(v);
                    setEditError("");
                  }}
                  onSave={saveSource}
                  saving={saving}
                  onCopy={async () => {
                    try {
                      await navigator.clipboard.writeText(await inlineArt(html));
                      notify("已复制完整 HTML");
                    } catch (e) {
                      failInfo("复制失败，请手动选择代码");
                      throw e;
                    }
                  }}
                />
              </Suspense>
            )}
          </div>
          <div className="mobile-action">
            {run ? (
              <button
                className="secondary"
                disabled={run.progress.step === "save"}
                onClick={() => abort.current?.abort()}
              >
                停止生成
              </button>
            ) : (
              <button className="primary" onClick={() => setMobileChat(true)}>
                <MessageSquare size={15} />
                {current ? "继续修改" : "编辑需求"}
              </button>
            )}
            {current && (
              <a href={"#/run/" + id} target="_blank" rel="noopener noreferrer">
                <SquareArrowOutUpRight size={16} />
                单独打开
              </a>
            )}
          </div>
        </section>
      </div>
      {panel === "name" && (
        <Modal title="重命名项目" onClose={() => setPanel(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitName();
            }}
          >
            <div className="modal-body">
              <input
                autoFocus
                aria-label="项目名称"
                className="rename-input"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button type="button" onClick={() => setPanel(null)} className="plain">
                取消
              </button>
              <button type="submit" disabled={!name.trim()} className="primary">
                保存
              </button>
            </div>
          </form>
        </Modal>
      )}
      {panel === "design" && current?.output.type === "app" && (
        <Appearance
          id={id}
          plan={current.output.plan}
          onClose={() => setPanel(null)}
          onApply={applyDesign}
        />
      )}
      {panel === "history" && historyVersion && (
        <Modal title="版本历史" onClose={() => setPanel(null)} className="version-dialog">
          <div className="versions-layout">
            <div className="history-list">
              {versions
                .map((v, i) => (
                  <button
                    key={v.id}
                    aria-pressed={v === historyVersion}
                    onClick={() => setHistoryId(v.id)}
                  >
                    <span>
                      <strong>版本 {i + 1}</strong>
                      {v === current && <em>当前</em>}
                      <small>{formatTime(v.created)}</small>
                    </span>
                    <span>{v.request}</span>
                  </button>
                ))
                .reverse()}
            </div>
            <div className="history-frame">
              <Preview
                html={compile(historyVersion.output)}
                label={"版本 " + (historyIndex + 1) + " 预览"}
              />
            </div>
          </div>
          <div className="history-foot">
            <p>历史预览使用初始数据，恢复版本只更新代码。</p>
            <button className="primary" disabled={historyVersion === current || busy} onClick={restore}>
              {historyVersion === current ? <Check size={16} /> : <ArchiveRestore size={16} />}
              {historyVersion === current ? "当前版本" : "恢复为新版本"}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
