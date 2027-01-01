import { modelName } from "./ui/Composer";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { trial, type Availability } from "./trial";
import { TrialDialog } from "./ui/TrialDialog";
import { Home } from "./home/Home";
import { Projects, type ProjectChange } from "./home/Projects";
import { sampleFromHash, type Sample } from "./home/samples";
import { Help, Toast, Spinner, type Notice, type Notify } from "./ui/common";
import type { BuildInput, Prefs } from "./ui/Composer";
import type { StyleChoice } from "../lib/domain/blueprint";

const Studio = lazy(() => import("./studio/Studio"));
const Run = lazy(() => import("./studio/Run"));
const SampleDialog = lazy(() => import("./home/SampleDialog").then((m) => ({ default: m.SampleDialog })));

function navigate(hash: string) {
  if (location.hash !== hash) location.hash = hash;
}

export default function App() {
  const [hash, setHash] = useState(() => location.hash);
  const [dialog, setDialog] = useState<"projects" | "help" | Sample | null>(() =>
    sampleFromHash(location.hash),
  );
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback<Notify>((message, options) => setNotice({ message, ...options }), []);
  const clear = useCallback(() => setNotice(null), []);
  const [models, setModels] = useState<string[]>([]);
  const [availability, setAvailability] = useState<Availability>("checking");
  const [showTrial, setShowTrial] = useState(false);
  const [model, setActiveModel] = useState("");
  const [projectModels, setProjectModels] = useState<Record<string, string>>({});
  const [change, setChange] = useState<ProjectChange>();
  const leaveGuard = useRef<(() => boolean) | null>(null);
  const [style, setStyle] = useState<StyleChoice>("auto");
  const [idea, setIdea] = useState(() => sessionStorage.getItem("kite:idea") ?? "");
  const start = useRef<{ id: string; input: BuildInput } | null>(null);
  const setDraft = (value: string) => {
    setIdea(value);
    sessionStorage.setItem("kite:idea", value);
  };
  const route = hash.match(/^#\/(p|run)\/([a-f0-9-]{36})$/);
  const pid = route?.[2];
  const chooseModel = (id: string | undefined, m: string) => {
    if (id) setProjectModels((prev) => ({ ...prev, [id]: m }));
    else setActiveModel(m);
    try {
      localStorage.setItem(id ? "kite:engine:" + id : "kite:engine", m);
    } catch {
      /* keep working for this session */
    }
  };
  let activeModel = model;
  if (pid && model) {
    let saved = projectModels[pid];
    try {
      saved ??= localStorage.getItem("kite:engine:" + pid) ?? "";
    } catch {
      /* use the default */
    }
    activeModel = saved && [...models, "local"].includes(saved) ? saved : (models[0] ?? "local");
  }
  const prefs: Prefs = {
    model: activeModel,
    models,
    trial: trial ? { availability, enable: () => setShowTrial(true), disable: disableTrial } : undefined,
    setModel: (m) => {
      chooseModel(pid, m);
      if (m !== activeModel)
        notify(
          m === "local"
            ? "已切换到端侧模式，需求留在本机"
            : m === "auto"
              ? "已切换到智能模式"
              : "已指定 " + modelName(m) + " 直接编程",
        );
    },
    style,
    setStyle,
  };
  function enableTrial(names: string[]) {
    setModels(["auto", ...names]);
    setAvailability("online");
    setShowTrial(false);
    chooseModel(pid, "auto");
    if (pid) setActiveModel("auto");
    notify("智能模式已启用，可直接发送需求。");
  }
  function disableTrial() {
    trial?.disconnect();
    setModels([]);
    setActiveModel("local");
    setProjectModels({});
    notify("已结束本页授权，需求留在当前浏览器。");
  }
  useEffect(() => {
    if (!trial) return;
    const controller = new AbortController();
    const check = () => trial?.checkExpiry();
    const expiry = models.length ? window.setTimeout(check, trial.remainingMs + 50) : undefined;
    document.addEventListener("visibilitychange", check);
    trial.onLost((message, state) => {
      setAvailability(state);
      setModels([]);
      setActiveModel("local");
      setProjectModels({});
      notify(message, { error: true });
    });
    if (!models.length)
      void trial.status(controller.signal).then((state) => {
        if (!controller.signal.aborted) setAvailability((old) => (old === "limited" ? "limited" : state));
      });
    return () => {
      controller.abort();
      window.clearTimeout(expiry);
      document.removeEventListener("visibilitychange", check);
      trial?.onLost();
    };
  }, [models.length, notify]);
  const close = () => {
    if (sampleFromHash(location.hash)) {
      history.replaceState(history.state, "", "#/");
      setHash("#/");
    }
    setDialog(null);
  };
  function chooseScene(sample: Sample & { key: string }) {
    history.replaceState(history.state, "", "#/sample/scene3d/" + sample.key);
    setHash(location.hash);
    setDialog(sample);
  }
  useEffect(() => {
    const changed = (event: HashChangeEvent) => {
      if (leaveGuard.current && !leaveGuard.current()) {
        history.replaceState(history.state, "", event.oldURL);
        return;
      }
      setHash(location.hash);
      setDialog(sampleFromHash(location.hash));
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    let mounted = true;
    api
      .settings()
      .then((cfg) => {
        if (!mounted) return;
        let stored: string | null = null;
        try {
          stored = localStorage.getItem("kite:engine");
        } catch {
          /* Session-only preferences. */
        }
        const active = cfg.models.length ? ["auto", ...cfg.models] : [];
        setModels(active);
        setActiveModel(stored && [...active, "local"].includes(stored) ? stored : (active[0] ?? "local"));
      })
      .catch((e: Error) => {
        if (mounted) {
          setActiveModel("local");
          notify(e.message, { error: true });
        }
      });
    return () => {
      mounted = false;
    };
  }, [notify]);
  useEffect(() => {
    document.title = route ? "Kite · 应用工作台" : "Kite · AI 应用工坊";
  }, [hash]);
  function open(id: string) {
    close();
    navigate("#/p/" + id);
  }
  function manage(change: ProjectChange) {
    if (route?.[2] !== change.id) return;
    if (change.archived) {
      close();
      navigate("#/");
      notify("已移入回收站，可在「我的项目」恢复。", {
        actionText: "查看项目",
        action: () => setDialog("projects"),
      });
    } else if (change.name) setChange(change);
  }
  function build(input: BuildInput) {
    const id = crypto.randomUUID();
    start.current = { id, input };
    chooseModel(id, input.model);
    setDraft("");
    open(id);
  }
  function create() {
    close();
    navigate("#/");
    requestAnimationFrame(() => document.getElementById("idea")?.focus());
  }
  return (
    <>
      <Suspense
        fallback={
          <div className="waiting">
            <Spinner />
            正在打开工作台
          </div>
        }
      >
        {!route ? (
          <Home
            prefs={prefs}
            draft={idea}
            setDraft={setDraft}
            onBuild={build}
            onHelp={() => setDialog("help")}
            onProjects={() => setDialog("projects")}
            onSample={setDialog}
          />
        ) : route[1] === "run" ? (
          <Run key={route[2]} id={route[2]} notify={notify} leaveGuard={leaveGuard} />
        ) : (
          <Studio
            key={route[2]}
            id={route[2]}
            prefs={prefs}
            change={change}
            leaveGuard={leaveGuard}
            initial={start.current?.id === route[2] ? start.current.input : undefined}
            onStarted={() => {
              start.current = null;
            }}
            onProjects={() => setDialog("projects")}
            onHelp={() => setDialog("help")}
            notify={notify}
          />
        )}
      </Suspense>
      {dialog === "projects" && (
        <Projects onClose={close} onOpen={open} onCreate={create} onChange={manage} />
      )}
      {dialog === "help" && <Help onClose={close} />}
      {dialog !== null && typeof dialog === "object" && (
        <Suspense
          fallback={
            <div className="toast">
              <Spinner />
              载入模板中
            </div>
          }
        >
          <SampleDialog
            sample={dialog}
            onScene={chooseScene}
            onClose={close}
            onOpen={(id) => {
              chooseModel(id, model || models[0] || "local");
              open(id);
            }}
          />
        </Suspense>
      )}
      {showTrial && trial && <TrialDialog close={() => setShowTrial(false)} onEnable={enableTrial} />}
      <Toast notice={notice} clear={clear} />
    </>
  );
}
