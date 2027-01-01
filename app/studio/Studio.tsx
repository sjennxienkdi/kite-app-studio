import { codeSuggestions } from "./suggestions";
import { browserDemo } from "../mode";
import type { Exchange } from "../../lib/agent/review";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  CircleAlert,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  ClipboardCheck,
  Database,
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
  MousePointer2,
  PanelsTopLeft,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  SquareArrowOutUpRight,
  Terminal,
  X,
  Box,
} from "lucide-react";
import { Composer, modelName, type Prefs, type BuildInput } from "../ui/Composer";
import { IconButton, Logo, Modal, Spinner, type Notify } from "../ui/common";
import { Preview, type SaveStatus } from "../ui/Preview";
import { createWriter, loadState } from "../state";
import { api, APIError } from "../api";
import {
  latest,
  type Activity,
  type Blueprint,
  type Output,
  type Project,
  type Revision,
} from "../../lib/domain/blueprint";
import { activityRecorder } from "./activity";
import { ReleaseCheck } from "./ReleaseCheck";
import "./workflow.css";
import "./element-editor.css";
import { TaskQueue } from "./TaskQueue";
import {
  maxPending,
  maxFailures,
  queueReducer,
  recoverSession,
  runnable,
  sessionKey,
  type Job,
  type FailureEntry,
  type SessionDraft,
} from "./queue";
import { compile, inlineArt } from "../../lib/renderer";
import { ConsolePanel } from "./ConsolePanel";
import { addFault, repairPrompt, type ConsoleEntry } from "../../lib/renderer/diagnostics";
import { probe, type InterfaceAudit } from "../../lib/renderer/sandbox";
import { PlanCard, ReviewPanel } from "./ReviewPanel";
import { reviewItems, type ReviewItem } from "./review";
import "./lab.css";
import { checkHTML } from "../../lib/agent/code";
import { createRevision, type Progress } from "./agent";
import { Appearance } from "./Appearance";
import { AgentTimeline, BuildProgress, Duration, stepNames } from "./Progress";
import { formatTime, type ProjectChange } from "../home/Projects";
import { reviewMarker } from "../../lib/agent/review";
import { CodeReviewDialog } from "./CodeReviewDialog";
import { SceneCheckpoint } from "./SceneCheckpoint";
const CodePane = lazy(() => import("./CodePane"));
const ElementEditor = lazy(() => import("./ElementEditor").then((m) => ({ default: m.ElementEditor })));
const HistoryPanel = lazy(() => import("./HistoryPanel"));
const DataPanel = lazy(() => import("./DataPanel"));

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
type Run = Job & { start: number; progress: Progress; events: Activity[] };
type Failure = Job & { reason: string; stopped: boolean; events?: Activity[] };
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
  if (out.type === "code") return codeSuggestions(out.html, revision.request);
  const { plan } = out,
    primary = plan.sections[0];
  const visual = plan.look === "dark" ? "换成浅色模式" : "换成深色模式";
  if (primary.kind === "scene3d") {
    const parts = primary.scene?.objects ?? [];
    const featured = parts.find((p) => ["space", "shade", "nose"].includes(p.id)) ?? parts[0];
    const key = featured?.name ?? "球体";
    const color = featured?.color.toLowerCase() === "#2862e4" ? "橙色" : "蓝色";
    return [
      "把" + key + "换成" + color,
      "把" + key + "改成" + (featured?.finish === "metal" ? "哑光" : "金属") + "材质",
      visual,
    ];
  }
  if (primary.kind === "focus")
    return [
      primary.options.minutes === 45 ? "专注改为 25 分钟" : "专注改为 45 分钟",
      plan.sections.some((s) => s.kind === "tasks") ? visual : "加一个待办清单",
      primary.options.art === "atlas" ? "换成日落背景" : "换成海景背景",
    ];
  if (primary.kind === "ledger")
    return [
      primary.options.budget === 3000 ? "预算设为 5000 元" : "预算设为 3000 元",
      primary.fields.some((f) => f.label === "标签") ? "添加支付方式字段" : "添加标签字段",
      visual,
    ];
  if (primary.kind === "tasks")
    return [
      primary.view === "board" ? "改成列表布局" : "改成看板布局",
      plan.sections.some((s) => s.kind === "focus") ? "添加日历" : "加一个番茄钟",
      primary.options.export ? visual : "开启 CSV 导出",
    ];
  if (primary.kind === "kanban") {
    return [
      !primary.options.weekly
        ? "增加本周周报"
        : !primary.fields.some((f) => f.label === "标签")
          ? "添加标签字段"
          : "添加日历视图",
      primary.options.export ? "切换紧凑布局" : "开启 CSV 导出",
      visual,
    ];
  }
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
  const [savedDraft] = useState(() => {
    try {
      return initial ? null : sessionStorage.getItem(sessionKey(id));
    } catch {
      return null;
    }
  });
  const [recovered] = useState(() => recoverSession(savedDraft));
  const [failures, setFailures] = useState<FailureEntry[]>(recovered.failures ?? []);
  const [draft, setDraft] = useState(recovered.draft);
  const [selectedContext, setSelectedContext] = useState("");
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [small, setSmall] = useState(false);
  const [mobileChat, setMobileChat] = useState(false);
  const [side, setSide] = useState<"chat" | "review" | "data">("chat");
  const [audit, setAudit] = useState<InterfaceAudit>();
  const [writing, setWriting] = useState("");
  const [dataVersion, setDataVersion] = useState(0);
  const [mobileUpdate, setMobileUpdate] = useState(false);
  const [queue, dispatch] = useReducer(queueReducer, {
    items: recovered.items,
    paused: !!recovered.items.length,
  });
  const [readyRevision, setReadyRevision] = useState<string>();
  const [runtimeHidden, setRuntimeHidden] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("saved");

  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);
  const runtime = consoleEntries.at(-1)?.message ?? "";
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [panel, setPanel] = useState<
    "history" | "name" | "design" | "elements" | "inspect" | "ask" | "capture" | null
  >(null);
  const [qa, setQa] = useState<{ id: string; rounds: Exchange[] }>();
  const [citation, setCitation] = useState<{ id: string; line: number }>();
  const [visualDirty, setVisualDirty] = useState(false);
  const [name, setName] = useState("");
  const [dirty, setDirty] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [historyId, setHistoryId] = useState("");
  const [jumpTo, setJumpTo] = useState("");
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const initialTask = useRef(initial);
  const beforeSwitch = useRef<(() => Promise<void>) | null>(null);
  const storageWarning = useRef(false);
  const current = project && latest(project);
  const html = useMemo(() => (current ? compile(current.output) : ""), [current]);
  const busy = !!run || saving;
  const save = (p: Project) => {
    setProject(p);
    document.title = p.name + " · Kite";
  };
  function recover(p?: Project) {
    const { active, failures } = recoverSession(
      savedDraft,
      p?.versions.map((v) => v.id),
    );
    setFailures(failures ?? []);
    if (!active) return;
    const known = failures?.find((f) => f.id === active.id);
    setFailure({
      ...active,
      reason: known?.reason ?? "上次任务未确认保存，已暂停。请核对需求后再生成。",
      stopped: known?.stopped ?? true,
      events: known?.events,
    });
    setDraft((text) => text || active.input.prompt);
    setMobileChat(true);
  }
  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const p = await api.project(id);
      if (mounted.current) {
        save(p);
        recover(p);
        for (const item of recovered.items) {
          if (p.versions.some((v) => v.id === item.id)) dispatch({ type: "remove", id: item.id });
        }
      }
    } catch (e) {
      if (mounted.current) {
        if (e instanceof APIError && e.status === 404 && recovered.first && recovered.active) recover();
        else setLoadError((e as Error).message);
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  };
  const dataPending = status === "error" || status === "saving";
  const outdated = status === "outdated";
  const blocked = dataPending || outdated;
  const locked = dirty !== null || busy || !!writing || dataPending || outdated;
  const changed = dirty !== null && dirty.replace(/\r\n?/g, "\n") !== html.replace(/\r\n?/g, "\n");
  const guardLeave = changed || busy || dataPending || visualDirty;
  const canFix = prefs.model !== "local" && prefs.models.length > 0;
  const showPreview = () => {
    setMobileChat(false);
    setTab("preview");
  };
  const showCode = () => {
    setMobileChat(false);
    setTab("code");
  };
  const openChat = () => {
    setSide("chat");
    setMobileChat(true);
  };
  const openReview = () => {
    setExpanded(false);
    setMobileChat(true);
    setTab("preview");
    setSide("review");
  };
  const reviewAction = (mode: "save" | "mobile") => {
    if (mode === "save") {
      setConsoleEntries([]);
      setReload((x) => x + 1);
      notify("正在重载预览，请核对刚才的操作是否保留");
    } else setSmall(true);
    showPreview();
  };
  const addFeedback = (text: string) => {
    const next = [draft, text].filter(Boolean).join("\n\n");
    if (next.length > 3000) {
      notify("当前对话草稿太长，请先精简。", { error: true });
      return false;
    }
    setExpanded(false);
    setDraft(next);
    setSelectedContext("");
    openChat();
    requestAnimationFrame(() => document.getElementById("followup")?.focus());
    notify("已把问题填入对话，确认后再发送");
    return true;
  };
  async function updateData(base: number, changes: Record<string, string | null>) {
    if (locked || !beforeSwitch.current || current?.id !== readyRevision) throw Error("请等待预览就绪。");
    setSaving(true);
    try {
      await beforeSwitch.current();
      const writer = createWriter(id, base);
      await writer.write({ clear: false, changes });
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("kite-state:" + id);
        channel.postMessage(writer.version);
        channel.close();
      }
      if (mounted.current) {
        setReadyRevision(undefined);
        setDataVersion(writer.version);
        setReload((x) => x + 1);
      }
      return writer.version;
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  async function checkItem(row: ReviewItem, checked: boolean) {
    if (!current || locked) return;
    setWriting(row.key);
    try {
      const result = await api.review(id, { revisionId: current.id, key: row.key, checked });
      if (mounted.current)
        setProject((p) => (p && latest(p).id === current.id ? { ...p, checked: result } : p));
    } catch (e) {
      failInfo((e as Error).message);
    } finally {
      if (mounted.current) setWriting("");
    }
  }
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
    setReadyRevision(undefined);
    setSide("chat");
    setAudit(undefined);
    setConsoleOpen(false);
    setConsoleEntries([]);
    setRuntimeHidden(false);
    setHistoryId("");
    setPanel(null);
    setDirty(null);
    setEditError("");
    setFailure(undefined);
  }
  async function build(input: BuildInput, jobId = crypto.randomUUID() as string, queued = false) {
    if (abort.current || saving || loading || loadError) return;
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
    setSide("chat");
    abort.current = ctrl;
    if (queued) dispatch({ type: "start", id: jobId });
    const start = Date.now();
    const activity = activityRecorder();
    const job = { id: jobId, input };
    const update = (progress: Progress) => {
      if (!mounted.current || ctrl.signal.aborted) return;
      const events = activity.update(progress);
      setRun({ start, ...job, progress, events });
      return events;
    };
    setFailure(undefined);
    setMobileUpdate(false);
    setTab("preview");
    if (!queued) setMobileChat(false);
    update({ step: "understand", detail: "正在读取需求" });
    try {
      if (input.model !== "local" && !prefs.models.includes(input.model))
        throw Error("此模型当前不可用，请重新选择生成方式。");
      const result = await createRevision({
        input,
        previous: current,
        projectId: id,
        models: prefs.models,
        signal: ctrl.signal,
        update,
      });
      ctrl.signal.throwIfAborted();
      const events = update({ step: "save", name: result.name, detail: "保存源码和版本记录" });
      await commit(result.name, { ...result.version, id: jobId, activity: events });
    } catch (e) {
      if (!mounted.current) return;
      const stopped = ctrl.signal.aborted;
      dispatch({ type: "pause" });
      const events = activity.finish();
      const reason = stopped
        ? "已停止生成，已保存的版本不受影响。"
        : String((e as Error).message).slice(0, 1600);
      setFailure({ ...job, events, reason, stopped });
      setFailures((entries) =>
        [
          ...entries.filter((f) => f.id !== job.id),
          {
            id: job.id,
            prompt: input.prompt,
            model: input.model,
            time: Date.now(),
            stopped,
            reason,
            events,
          },
        ].slice(-maxFailures),
      );
      setDraft((text) => text || input.prompt);
      setTab("preview");
      if (current) setMobileChat(true);
    } finally {
      if (mounted.current) setRun(null);
      abort.current = null;
    }
  }
  const queueMode = !!run || (!failure && queue.items.length > 0);
  function enqueue(input: BuildInput) {
    if (
      input.model === "local" &&
      (input.prompt.includes(reviewMarker) || /请修复 v\d+ 预览中的运行错误/.test(input.prompt))
    ) {
      return failInfo("端侧模式不能自动修复代码。请选智能模式，或在代码页手动修改。");
    }
    const request = selectedContext
      ? { ...input, prompt: input.prompt + "\n\n" + selectedContext }
      : input;
    if (request.prompt.length > 3000) return failInfo("加上选中位置后超过 3000 字，请精简需求。");
    if (queueMode) {
      if (queue.items.length >= maxPending) return failInfo("队列已满，请先完成或移除部分需求。");
      dispatch({ type: "append", job: { input: request, id: crypto.randomUUID() } });
      setSelectedContext("");
      setDraft("");
      return;
    }
    if (busy || blocked || dirty !== null || abort.current) return;
    setSelectedContext("");
    setDraft("");
    void build({ ...request, sheet: failure?.input.sheet });
  }

  // Take the next job only after React has committed the preceding revision
  // and the new preview has finished initialising its own storage writer.
  useEffect(() => {
    const job = runnable(queue, {
      revision: current?.id,
      ready: readyRevision,
      blocked: blocked || !!runtime || !!loadError || !prefs.model,
      busy: busy || loading || !!abort.current || !!initialTask.current,
      editing: dirty !== null || !!panel || publishOpen || !!writing,
      failed: !!failure,
    });
    if (job && beforeSwitch.current) void build(job.input, job.id, true);
  });
  const activeId = run?.id ?? failure?.id;
  const activeInput = run?.input ?? failure?.input;
  useEffect(() => {
    if (loading || loadError || initialTask.current) return;
    const data: SessionDraft = {
      draft,
      items: queue.items,
      first: !project,
      active: activeId && activeInput ? { id: activeId, input: activeInput } : undefined,
      failures: failures.length ? failures : undefined,
    };
    try {
      if (draft || data.active || data.items.length || failures.length)
        sessionStorage.setItem(sessionKey(id), JSON.stringify(data));
      else sessionStorage.removeItem(sessionKey(id));
    } catch {
      if (!storageWarning.current) failInfo("浏览器无法暂存需求，请在离开前完成队列。");
      storageWarning.current = true;
    }
  }, [activeId, activeInput, draft, queue.items, failures, id, !!project, loading, loadError, failInfo]);
  function resume() {
    if (failure) {
      if (draft === failure.input.prompt) setDraft("");
      setFailure(undefined);
    }
    dispatch({ type: "resume" });
  }
  const reportConsole = useCallback((entry: ConsoleEntry) => {
    setRuntimeHidden(false);
    setConsoleEntries((entries) => addFault(entries, entry));
    dispatch({ type: "pause" });
  }, []);
  const reportProblem = useCallback(
    (message: string) => reportConsole({ kind: "page", message }),
    [reportConsole],
  );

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
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    // The composer and suggestions can resize after the version card mounts.
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    pinned.current = true;
    observer.observe(el);
    if (el.lastElementChild) observer.observe(el.lastElementChild);
    if (mobileChat) setMobileUpdate(false);
    return () => observer.disconnect();
  }, [project?.versions.length, !!run, failure, mobileChat, side]);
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
          : "离开工作台会中止生成或丢弃未保存的编辑。确认离开吗？",
      );
    return () => {
      leaveGuard.current = null;
    };
  }, [leaveGuard, guardLeave, dataPending]);
  const retry = () => {
    if (!failure || blocked || busy || dirty !== null || !prefs.model) return;
    if (draft === failure.input.prompt) setDraft("");
    void build({ ...failure.input, model: prefs.model });
  };
  async function saveSource() {
    if (dirty === null || !changed || busy || !project) return;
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
  const checks = useMemo(() => reviewItems(project?.versions ?? []), [project?.versions]);
  const checked = project?.checked ?? [];
  const completed = checks.filter((c) => checked.includes(c.key)).length;
  const needsReview = !!runtime || !!audit?.missingSubmit;
  async function saveElements(output: Output, titles: string[]) {
    if (locked || !current || !project) throw Error("请先确认预览数据已保存。");
    setSaving(true);
    try {
      const doc = compile(output);
      checkHTML(doc);
      await probe(doc, AbortSignal.timeout(12000), await loadState(id));
      await commit(project.name, {
        id: crypto.randomUUID(),
        created: Date.now(),
        engine: "design",
        request: "点选编辑 · " + titles.join("、"),
        summary: "已将 " + titles.length + " 处局部修改保存为新版本，原有记录继续保留。",
        output,
      });
      notify("点选修改已保存");
    } finally {
      setSaving(false);
    }
  }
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
        brief: undefined,
        modelName: undefined,
        activity: undefined,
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
  function jump(v: Revision) {
    setSide("chat");
    setJumpTo(v.id);
    setExpanded(false);
    setMobileChat(true);
    setPanel(null);
  }
  useEffect(() => {
    if (!jumpTo) return;
    const el = document.getElementById("exchange-" + jumpTo);
    const tick = requestAnimationFrame(() => {
      el?.scrollIntoView({ block: "start", behavior: "instant" });
      el?.focus({ preventScroll: true });
    });
    const end = setTimeout(() => setJumpTo(""), 2500);
    return () => {
      cancelAnimationFrame(tick);
      clearTimeout(end);
    };
  }, [jumpTo, panel]);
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
    if (!current || locked || !consoleEntries.length) return;
    if (addFeedback(repairPrompt(consoleEntries, versions.length))) {
      setConsoleOpen(false);
      if (!canFix) notify("已填入修复草稿，需选择智能模式或手动修改代码");
    }
  }
  function reloadPreview() {
    setConsoleEntries([]);
    setRuntimeHidden(false);
    setReload((x) => x + 1);
    showPreview();
  }
  function showConsole() {
    setPublishOpen(false);
    setConsoleOpen(true);
    showPreview();
  }
  const consoleButton = current && (
    <button
      className={"console-action" + (runtime ? " has-errors" : "")}
      aria-label={"预览 Console" + (runtime ? " · " + consoleEntries.length + " 条错误" : "")}
      aria-expanded={consoleOpen}
      title="查看预览运行日志"
      onClick={() => setConsoleOpen((open) => !open)}
    >
      <Terminal size={16} />
      <span>Console</span>
      {runtime && <b>{consoleEntries.length}</b>}
    </button>
  );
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
            className="secondary export"
            aria-label="导出与发布检查"
            onClick={() => setPublishOpen(true)}
            disabled={!project || dirty !== null || busy}
            title="导出 HTML 与发布前检查"
          >
            <Download size={16} />
            <span>导出与检查</span>
          </button>
        </div>
      </header>
      <div className="mobile-tabs">
        <button aria-pressed={mobileChat} onClick={openChat}>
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
          代码{changed && " *"}
        </button>
      </div>
      <div className="studio-layout">
        <section className={"chat side-" + side}>
          <div className="chat-top">
            <nav aria-label="项目工具" className="lab-tabs">
              <button aria-pressed={side === "chat"} onClick={() => setSide("chat")}>
                <MessageSquare />
                对话
              </button>
              <button aria-pressed={side === "review"} onClick={openReview} disabled={!current}>
                <ClipboardCheck />
                验收{needsReview && <i aria-label="发现待检查项" />}
              </button>
              <button aria-pressed={side === "data"} onClick={() => setSide("data")} disabled={!current}>
                <Database />
                数据
              </button>
            </nav>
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
          {current && side === "review" && (
            <ReviewPanel
              key={current.id}
              items={checks}
              checked={checked}
              version={versions.length}
              brief={versions[0].brief}
              ready={readyRevision === current.id}
              audit={audit}
              status={status}
              runtime={runtime}
              writing={writing}
              locked={locked}
              onCheck={checkItem}
              onDraft={addFeedback}
              onAction={reviewAction}
              onExport={() => setPublishOpen(true)}
              onPreview={() => {
                showPreview();
                if (matchMedia("(min-width:801px)").matches) setExpanded(true);
              }}
            />
          )}
          {current && side === "data" && (
            <Suspense
              fallback={
                <div className="waiting">
                  <Spinner />
                  正在读取数据
                </div>
              }
            >
              <DataPanel
                key={current.id}
                projectId={id}
                name={project!.name}
                output={current.output}
                status={status}
                version={dataVersion}
                notify={notify}
                showPreview={showPreview}
                onChange={updateData}
                locked={locked || current.id !== readyRevision}
              />
            </Suspense>
          )}
          <div
            className="chat-log"
            ref={log}
            onScroll={({ currentTarget: el }) => {
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
            }}
          >
            {versions.map((v, index) => (
              <div
                key={v.id}
                id={"exchange-" + v.id}
                tabIndex={-1}
                className={"exchange" + (jumpTo === v.id ? " highlighted" : "")}
              >
                <div className="prompt-bubble">{v.brief?.original ?? v.request}</div>
                {v.brief && <PlanCard brief={v.brief} />}
                <AgentTitle sub={v.modelName || names[v.engine]} />
                <AgentTimeline events={v.activity} />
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
                {current === v && !run && (
                  <div className="revision-actions">
                    <button
                      className={"review-link" + (needsReview ? " issue" : "")}
                      onClick={openReview}
                    >
                      {needsReview ? <CircleAlert size={16} /> : <ClipboardCheck size={16} />}
                      <span>
                        {runtime
                          ? "查看运行问题"
                          : audit?.missingSubmit
                            ? "核对表单提交入口"
                            : completed === checks.length
                              ? "试用清单已完成"
                              : "对照清单试用"}
                      </span>
                      <small>
                        {completed}/{checks.length}
                      </small>
                      <ChevronRight size={14} />
                    </button>
                    <button
                      className="ask-about"
                      disabled={locked}
                      onClick={() => setPanel("ask")}
                      title="只读问答，不修改版本"
                    >
                      <MessageSquare size={15} /> 问应用
                    </button>
                  </div>
                )}
              </div>
            ))}
            {failures.some((f) => f.id !== failure?.id) && (
              <details className="past-attempts">
                <summary>
                  此前未完成的需求 · {failures.filter((f) => f.id !== failure?.id).length}
                </summary>
                {failures
                  .filter((f) => f.id !== failure?.id)
                  .slice()
                  .reverse()
                  .map((f) => (
                    <div className="exchange" key={f.id}>
                      <div className="prompt-bubble">{f.prompt}</div>
                      <AgentTitle sub={modelName(f.model) + " · " + formatTime(f.time)} />
                      <AgentTimeline events={f.events} mode={f.stopped ? "stopped" : "failed"} />
                      <p className="agent-note">{f.reason}</p>
                      <button
                        className="retry"
                        disabled={draft.length + f.prompt.length + (draft ? 1 : 0) > 3000}
                        onClick={() => {
                          setDraft((text) => (text ? text + "\n" + f.prompt : f.prompt));
                          requestAnimationFrame(() => document.getElementById("followup")?.focus());
                        }}
                      >
                        复用这段需求
                      </button>
                    </div>
                  ))}
                <small>仅保留此标签页最近 {maxFailures} 次未完成记录，复用时不带附件。</small>
              </details>
            )}
            {run && (
              <div className="exchange">
                <div className="prompt-bubble">{run.input.brief?.original ?? run.input.prompt}</div>
                {run.input.brief && <PlanCard brief={run.input.brief} />}
                <AgentTitle sub={modelName(run.input.model)} />
                <div className="status-line">
                  <Spinner size={16} />
                  {stepNames[run.progress.step]}
                  <Duration start={run.start} />
                </div>
                <p className="agent-note">{run.progress.detail}</p>
                <AgentTimeline events={run.events} mode="live" />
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
                <div className="prompt-bubble">
                  {failure.input.brief?.original ?? failure.input.prompt}
                </div>
                {failure.input.brief && <PlanCard brief={failure.input.brief} />}
                <AgentTitle sub={modelName(failure.input.model)} />
                <AgentTimeline events={failure.events} mode={failure.stopped ? "stopped" : "failed"} />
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
            {current && !locked && !failure && !queue.items.length && !draft.trim() && (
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
            <TaskQueue
              state={queue}
              dispatch={dispatch}
              models={prefs.models}
              resume={resume}
              canResume={
                !blocked &&
                !runtime &&
                dirty === null &&
                !!prefs.model &&
                (!!run || (!!current && current.id === readyRevision))
              }
              failed={!!failure && !!current}
              reason={
                !current && !run
                  ? "先完成首版，才能继续修改。"
                  : runtime
                    ? "请先修复预览错误或重新加载。"
                    : failure
                      ? "可重试原需求，或跳过后执行剩余需求。"
                      : !run && current && readyRevision !== current.id
                        ? "等待预览加载完成…"
                        : undefined
              }
            />
            {selectedContext && (
              <div className="selected-context" role="status">
                <span>
                  已选中：
                  {selectedContext
                    .replace(/^【点选修改】\s*/, "")
                    .replace(/\n页面位置 .*/, "")
                    .replace(/选中元素 <button>/, "按钮")
                    .replace(/选中元素 <h[1-6]>/, "标题")
                    .replace(/选中元素 <p>/, "段落")
                    .replace(/选中元素 <[^>]+>/, "页面元素")}
                </span>
                <IconButton label="移除选中位置" onClick={() => setSelectedContext("")}>
                  <X size={14} />
                </IconButton>
              </div>
            )}
            <Composer
              studio
              prefs={{ ...prefs, style: failure?.input.style ?? "auto" }}
              draft={draft}
              setDraft={setDraft}
              running={!!run}
              onStop={run?.progress.step === "save" ? undefined : () => abort.current?.abort()}
              onSubmit={enqueue}
              placeholder={
                dirty !== null
                  ? "保存或取消代码编辑后再继续"
                  : queueMode
                    ? "继续输入，按顺序加入队列…"
                    : project
                      ? "告诉 Kite 你还想改什么…"
                      : "描述你想创建的应用…"
              }
              disabled={dirty !== null || saving}
              submitBlocked={blocked}
              allowQueue={queueMode}
            />
            <div className="footnote">
              {browserDemo ? "仅存于当前浏览器" : "数据保存在本机"} · Enter 发送
            </div>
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
                代码{changed && " *"}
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
              {current && (
                <button
                  className="element-action"
                  aria-label="点选编辑"
                  title="点选编辑"
                  disabled={locked || !readyRevision}
                  onClick={() => setPanel("elements")}
                >
                  <MousePointer2 size={16} />
                  <span>点选编辑</span>
                </button>
              )}
              {current?.output.type === "app" &&
                current.output.plan.sections[0].kind === "scene3d" &&
                !run && (
                  <button
                    className="element-action scene-save-action"
                    aria-label="保存当前造型为版本"
                    title="把预览中的部件、关节与视角保存为新版本"
                    disabled={locked || !readyRevision}
                    onClick={() => setPanel("capture")}
                  >
                    <Box size={16} />
                    <span>保存造型</span>
                  </button>
                )}
              {consoleButton}
              <IconButton
                label="重新加载预览"
                disabled={!current || blocked || busy}
                onClick={reloadPreview}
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
              <button className="update-detail" onClick={openChat}>
                <strong>v{versions.length}</strong>
                <span>{current.notes?.at(-1) || current.summary}</span>
                <small>详情</small>
              </button>
              <IconButton label="关闭版本提示" onClick={() => setMobileUpdate(false)}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {runtime && !runtimeHidden && (
            <div className="inline-error studio-warning" role="alert">
              <span>预览出错 · {runtime}</span>
              <button onClick={showConsole}>查看日志</button>
              {tab === "preview" && <button onClick={showCode}>查看代码</button>}
              {!canFix && versions.length > 1 && (
                <button onClick={() => history(versions.at(-2))} disabled={locked}>
                  查看上一版
                </button>
              )}
              <IconButton label="关闭提醒" onClick={() => setRuntimeHidden(true)}>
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
            {consoleOpen && current && (
              <ConsolePanel
                entries={consoleEntries}
                close={() => setConsoleOpen(false)}
                repair={fix}
                reload={reloadPreview}
                locked={locked}
                local={!canFix}
              />
            )}
            <div className={"frame-box" + (small ? " narrow" : "") + (tab === "code" ? " off" : "")}>
              {current ? (
                <Preview
                  key={current.id}
                  label="应用预览"
                  projectId={id}
                  html={html}
                  reload={reload}
                  beforeSwitch={beforeSwitch}
                  frozen={saving || run?.progress.step === "save"}
                  onProblem={reportProblem}
                  onConsole={reportConsole}
                  onReady={(ready) => {
                    setReadyRevision(ready ? current.id : undefined);
                    if (!ready) setConsoleEntries([]);
                  }}
                  onStatus={setStatus}
                  onSaved={setDataVersion}
                  onAudit={setAudit}
                  onToast={failInfo}
                />
              ) : run ? (
                <BuildProgress
                  events={run.events}
                  progress={run.progress}
                  start={run.start}
                  code={() => setTab("code")}
                />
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
                  onAsk={locked ? undefined : () => setPanel("inspect")}
                  citation={citation?.id === current?.id ? citation : undefined}
                  onLocated={() => setCitation(undefined)}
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
            {consoleButton}
            {current?.output.type === "app" &&
              current.output.plan.sections[0].kind === "scene3d" &&
              !run && (
                <button
                  aria-label="保存当前造型为版本"
                  title="保存当前造型为版本"
                  disabled={locked || !readyRevision}
                  onClick={() => setPanel("capture")}
                >
                  <Box size={15} /> 保存造型
                </button>
              )}
            {current && !run && (
              <button
                aria-label="点选编辑"
                disabled={locked || !readyRevision}
                onClick={() => setPanel("elements")}
              >
                <MousePointer2 size={15} />
                点选编辑
              </button>
            )}
            {run ? (
              <button
                className="secondary"
                disabled={run.progress.step === "save"}
                onClick={() => abort.current?.abort()}
              >
                停止生成
              </button>
            ) : (
              <button className="primary" onClick={openChat}>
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
      {publishOpen && current && project && (
        <ReleaseCheck
          html={html}
          name={project.name}
          id={id}
          number={versions.length}
          imported={
            current.output.type === "app"
              ? current.output.plan.sections.reduce(
                  (n, s) => n + (s.initialData === "imported" ? s.rows.length : 0),
                  0,
                )
              : 0
          }
          runtime={runtime}
          consoleCount={consoleEntries.length}
          openConsole={showConsole}
          ready={readyRevision === current.id}
          status={status}
          notify={notify}
          onClose={() => setPublishOpen(false)}
          preview={(mobile) => {
            setSmall(mobile);
            showPreview();
            setPublishOpen(false);
            notify(mobile ? "已切换为手机预览" : "已切换为桌面预览");
          }}
          source={() => {
            showCode();
            setRuntimeHidden(false);
            setPublishOpen(false);
          }}
          revise={(text) => {
            setPublishOpen(false);
            addFeedback(text);
          }}
        />
      )}
      {panel === "elements" && current && (
        <Suspense
          fallback={
            <Modal title="点选编辑" onClose={() => setPanel(null)}>
              <div className="modal-body">
                <Spinner /> 正在加载编辑工具…
              </div>
            </Modal>
          }
        >
          <ElementEditor
            output={current.output}
            id={id}
            html={html}
            onClose={() => setPanel(null)}
            canSave={!blocked && dirty === null}
            onDirty={setVisualDirty}
            draftSize={draft.length}
            switchModel={prefs.model === "local"}
            onAsk={
              prefs.models.length
                ? (value) => {
                    if (prefs.model === "local") prefs.setModel("auto");
                    const lines = value.split("\n");
                    const request = lines.pop() || value;
                    setSelectedContext(lines.join("\n"));
                    setPanel(null);
                    setExpanded(false);
                    openChat();
                    setDraft((text) => (text ? text + "\n\n" + request : request));
                    requestAnimationFrame(() => document.getElementById("followup")?.focus());
                    notify("已带入选中位置，请确认后发送");
                  }
                : undefined
            }
            apply={saveElements}
          />
        </Suspense>
      )}
      {panel === "capture" &&
        current?.output.type === "app" &&
        current.output.plan.sections[0].kind === "scene3d" && (
          <SceneCheckpoint
            plan={current.output.plan}
            id={id}
            onClose={() => setPanel(null)}
            onSave={async (next) => {
              await commit(project!.name, {
                id: crypto.randomUUID(),
                created: Date.now(),
                engine: "design",
                request: "保存当前三维造型",
                summary: "已将预览中的部件、姿态和视角保存为新版本。",
                output: { type: "app", plan: next },
              });
            }}
          />
        )}
      {(panel === "inspect" || panel === "ask") && current && (
        <CodeReviewDialog
          key={current.id}
          version={versions.length}
          html={html}
          prefs={prefs}
          initialAsk={panel === "ask"}
          rounds={qa?.id === current.id ? qa.rounds : []}
          onRounds={(rounds) => setQa({ id: current.id, rounds: rounds.slice(-5) })}
          onLocate={(line) => {
            setCitation({ id: current.id, line });
            setPanel(null);
            showCode();
          }}
          onClose={() => setPanel(null)}
          onDraft={addFeedback}
        />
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
        <Suspense
          fallback={
            <Modal title="版本历史" onClose={() => setPanel(null)}>
              <div className="modal-body">
                <Spinner /> 正在加载版本…
              </div>
            </Modal>
          }
        >
          <HistoryPanel
            versions={versions}
            index={historyIndex}
            choose={setHistoryId}
            busy={busy}
            blocked={blocked}
            close={() => setPanel(null)}
            restore={restore}
            jump={jump}
          />
        </Suspense>
      )}
    </main>
  );
}
