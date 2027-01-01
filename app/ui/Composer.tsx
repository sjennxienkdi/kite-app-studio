import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useId,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import {
  Brush,
  Check,
  CircleStop,
  Cpu,
  FileSpreadsheet,
  Orbit,
  Palette,
  Paperclip,
  Sparkles,
  X,
  CornerDownLeft,
  Cloud,
  ScanLine,
  ListChecks,
} from "lucide-react";
import { LIMITS, looks, type ImportedData, type StyleChoice } from "../../lib/domain/blueprint";
import { lookLabels } from "../../lib/agent/style";
import { localGap } from "../../lib/agent/coverage";
import { readSheet } from "../../lib/agent/import";
import type { Availability } from "../trial";
import { warmModel } from "../../lib/agent/semantic";
import type { ApprovedBrief } from "../../lib/domain/brief";
import { Dropdown, IconButton, Spinner } from "./common";
const PlanDialog = lazy(() => import("../home/PlanDialog"));

export interface BuildInput {
  prompt: string;
  model: string;
  style: StyleChoice;
  sheet?: ImportedData;
  brief?: ApprovedBrief;
}
export interface Prefs {
  model: string;
  models: string[];
  trial?: { availability: Availability; enable: () => void; disable: () => void };
  setModel: (x: string) => void;
  style: StyleChoice;
  setStyle: (v: StyleChoice) => void;
}
export const modelName = (id: string) => {
  const names: Record<string, string> = {
    auto: "智能模式",
    "gpt-6.2-sol": "GPT-6.2 Sol",
    "gpt-6.3-astra": "GPT-6.3 Astra",
    "deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
    "kimi-k3.1-pro": "Kimi K3.1 Pro",
    "minimax-m4": "MiniMax M4",
    local: "端侧模式",
  };
  return names[id?.split("/").at(-1) ?? ""] ?? (id || "正在连接");
};
function ModelMark({ value }: { value: string }) {
  if (value === "auto") return <Sparkles size={17} />;
  if (value === "local") return <Cpu size={17} />;
  if (value.includes("deepseek")) return <Cloud size={17} />;
  if (value.includes("gpt")) return <Orbit size={17} />;
  return <ScanLine size={17} />;
}
const styles = (["auto", ...looks] as StyleChoice[]).map((value) => ({
  value,
  label: lookLabels[value],
  icon: value === "auto" ? <Palette size={16} /> : <span className={"swatch " + value} />,
}));
export function Composer({
  prefs,
  draft,
  setDraft,
  onSubmit,
  studio = false,
  running = false,
  onStop,
  placeholder,
  disabled = false,
  submitBlocked = false,
  allowQueue = false,
}: {
  prefs: Prefs;
  draft: string;
  setDraft: (v: string) => void;
  onSubmit: (input: BuildInput) => void;
  studio?: boolean;
  running?: boolean;
  onStop?: () => void;
  placeholder?: string;
  disabled?: boolean;
  submitBlocked?: boolean;
  allowQueue?: boolean;
}) {
  const { model, models, setModel, style, setStyle } = prefs;
  const input = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<ImportedData>();
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const helpId = useId();
  const [parsing, setParsing] = useState(false);
  const [planning, setPlanning] = useState<BuildInput>();
  useEffect(() => {
    if (!input.current || !studio) return;
    input.current.style.height = "auto";
    input.current.style.height = Math.min(164, Math.max(74, input.current.scrollHeight)) + "px";
  }, [studio, draft]);
  const loadFile = async (f?: File) => {
    if (!f) return;
    setError("");
    setParsing(true);
    try {
      if (!/\.(csv|tsv)$/i.test(f.name) || f.size > LIMITS.upload)
        throw Error("请上传 64 KB 以内的 CSV 或 TSV 表格。");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
      const data = readSheet(text, f.name);
      setSheet(data);
      if (!draft.trim()) setDraft("根据这份表格做一个管理工具，支持搜索、统计和导出 CSV。");
      input.current?.focus();
    } catch (e) {
      setError(
        e instanceof TypeError ? "表格编码不正确，请另存为 UTF-8 CSV 后重试。" : (e as Error).message,
      );
    } finally {
      setParsing(false);
      if (file.current) file.current.value = "";
    }
  };
  function submit(plan = false) {
    if ((running && !allowQueue) || disabled || parsing || submitBlocked) return;
    if (!draft.trim()) {
      setError("先写下想做的应用，或选一个下方的灵感。");
      input.current?.focus();
      return;
    }
    if (!model) {
      setError("工作台正在初始化，请稍后再试。");
      return;
    }
    setError("");
    const build = { prompt: draft.trim(), model, style, sheet };
    if (
      plan ||
      (!studio &&
        model === "local" &&
        !sheet &&
        !draft.includes("\n\n以确认后的方案为准\n") &&
        localGap(build.prompt))
    ) {
      setPlanning(build);
      return;
    }
    onSubmit(build);
    setSheet(undefined);
  }
  const keydown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      submit();
    }
  };
  const allModelOptions = [...models, "local"].map((value) => ({
    value,
    label: modelName(value),
    icon: <ModelMark value={value} />,
    detail:
      value === "local"
        ? "离线组合常用功能"
        : value === "auto"
          ? "模型规划，按需编写代码"
          : value === models[1]
            ? "默认模型 · 直接编程"
            : "直接编程",
  }));
  const quickModels = allModelOptions.filter(
    (option) => option.value === "auto" || option.value === "local",
  );
  if (prefs.trial && !models.length)
    quickModels.unshift({
      value: "auto",
      label: "智能模式",
      icon: <ModelMark value="auto" />,
      detail: "启用在线模型，按需编写代码",
    });
  const specifiedModels = allModelOptions.filter(
    (option) => option.value !== "auto" && option.value !== "local",
  );
  const selectedSpecified = specifiedModels.some((option) => option.value === model);
  return (
    <div
      className={
        "composer-shell " + (studio ? "mini " : "") + (drag ? "drag" : "") + (error ? " invalid" : "")
      }
      onDragOver={(e) => {
        if (!studio) {
          e.preventDefault();
          setDrag(true);
        }
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!studio) void loadFile(e.dataTransfer.files[0]);
      }}
    >
      <div className="composer">
        {sheet && (
          <div className="attachment">
            <FileSpreadsheet size={18} />
            <span>{sheet.filename}</span>
            <small>{sheet.rows.length} 行</small>
            <IconButton label="移除表格" onClick={() => setSheet(undefined)}>
              <X size={14} />
            </IconButton>
          </div>
        )}
        <textarea
          ref={input}
          value={draft}
          id={studio ? "followup" : "idea"}
          aria-label={studio ? "继续修改应用" : "描述你的应用"}
          disabled={disabled}
          maxLength={LIMITS.prompt}
          aria-describedby={helpId}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
          }}
          onKeyDown={keydown}
          onFocus={() => {
            if (model === "local") warmModel();
          }}
          placeholder={
            placeholder ??
            (studio ? "告诉 Kite 你还想改什么…" : "描述你的想法，例如：做一个可以记录每天开销的记账应用…")
          }
        />
        <div className="composer-bottom">
          <div className="composer-tools">
            {!studio && (
              <>
                <IconButton
                  label="导入 CSV 或 TSV 表格（最多 50 行）"
                  className="attach-btn"
                  onClick={() => file.current?.click()}
                >
                  <Paperclip />
                </IconButton>
                <input
                  ref={file}
                  type="file"
                  hidden
                  accept=".csv,.tsv"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => void loadFile(e.target.files?.[0])}
                />
                <span className="split-line" />
              </>
            )}
            <Dropdown
              className="model-selector"
              label="选择模型"
              options={quickModels}
              value={selectedSpecified ? "auto" : model || "local"}
              up={studio}
              onChange={(v) => {
                if (v === "auto" && prefs.trial && !models.length) return prefs.trial.enable();
                setModel(v);
                if (v === "local") warmModel();
              }}
            />
            {model !== "local" && specifiedModels.length > 0 && (
              <Dropdown
                className="model-specific"
                label="指定模型"
                options={[
                  {
                    value: "auto",
                    label: "自动选择",
                    detail: "由智能模式决定生成方式",
                    icon: <Sparkles size={16} />,
                  },
                  ...specifiedModels,
                ]}
                value={selectedSpecified ? model : "auto"}
                up={studio}
                trigger={<span>{selectedSpecified ? modelName(model) : "指定模型"}</span>}
                onChange={setModel}
              />
            )}
            {!studio && (
              <Dropdown
                label="应用风格"
                className="style-selector"
                value={style}
                onChange={setStyle}
                options={styles}
                icon={<Brush size={16} />}
              />
            )}
          </div>
          {!studio && (
            <button
              type="button"
              className="plan-action"
              title="先看方案"
              aria-label="先看方案"
              onClick={() => submit(true)}
              disabled={disabled || submitBlocked || parsing || !model || !!planning}
            >
              <Suspense fallback={null}>
                {planning ? <Spinner size={16} /> : <ListChecks size={17} />}
              </Suspense>
              <span>先看方案</span>
            </button>
          )}
          {running && (!allowQueue || !draft.trim()) ? (
            <button
              type="button"
              className="stop-btn"
              onClick={onStop}
              disabled={!onStop}
              title="停止生成"
              aria-label="停止本次生成"
            >
              <CircleStop size={18} />
              停止
            </button>
          ) : (
            <button
              type="button"
              className="primary generate"
              onClick={() => submit()}
              disabled={
                disabled || submitBlocked || parsing || !!planning || !model || (studio && !draft.trim())
              }
              aria-label={studio ? (allowQueue ? "加入队列" : "发送修改需求") : "生成应用"}
            >
              {studio ? (
                <>
                  <CornerDownLeft size={16} />
                  {allowQueue ? "加入队列" : "发送"}
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  <span>生成应用</span>
                </>
              )}
            </button>
          )}
        </div>
        <div id={helpId} className="sr-only">
          按 Enter 发送，Shift 加 Enter 换行。
        </div>
        {draft.length > LIMITS.prompt - 120 && (
          <span className="char-count">
            {draft.length}/{LIMITS.prompt}
          </span>
        )}
        {drag && (
          <div className="drop-area">
            <FileSpreadsheet />
            松开导入表格
          </div>
        )}
      </div>
      {planning && (
        <Suspense fallback={null}>
          <PlanDialog
            input={planning}
            models={models}
            enableTrial={prefs.trial?.enable}
            close={() => setPlanning(undefined)}
            accept={(prompt, build, brief, modelOverride) => {
              setPlanning(undefined);
              if (modelOverride && modelOverride !== planning.model) setModel(modelOverride);
              if (build) {
                onSubmit({ ...planning, prompt, brief, model: modelOverride ?? planning.model });
                setSheet(undefined);
              } else {
                setDraft(prompt);
                requestAnimationFrame(() => input.current?.focus());
              }
            }}
          />
        </Suspense>
      )}
      {error ? (
        <div role="alert" className="composer-error">
          {error}
          <IconButton label="关闭提示" onClick={() => setError("")}>
            <X size={14} />
          </IconButton>
        </div>
      ) : (
        sheet && (
          <div className="sheet-info">
            <Check size={15} />
            表格将作为初始数据{model === "local" ? "保留在本机" : "发送给所选模型"}，请勿上传敏感信息
          </div>
        )
      )}
    </div>
  );
}
