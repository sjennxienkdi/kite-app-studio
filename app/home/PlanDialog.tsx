import { useEffect, useState, useRef } from "react";
import { Check, FilePenLine, Plus, Sparkles, Trash2, RotateCw } from "lucide-react";
import { LIMITS } from "../../lib/domain/blueprint";
import { buildBriefPrompt, outlineFromPlan, readBrief, type Brief } from "../../lib/agent/brief";
import { infer } from "../../lib/agent/semantic";
import { planApp } from "../../lib/agent/planner";
import { generateStream } from "../api";
import { type BuildInput, modelName } from "../ui/Composer";
import { Modal, IconButton, Spinner } from "../ui/common";
import "./plan.css";

interface Props {
  input: BuildInput;
  models: string[];
  close: () => void;
  accept: (text: string, build: boolean) => void;
}

export default function PlanDialog({ input, models, close, accept }: Props) {
  const [request, setRequest] = useState(input.prompt);
  const [brief, setBrief] = useState<Brief>();
  const [answers, setAnswers] = useState<(string | undefined)[]>([]);
  const [extra, setExtra] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [fallback, setFallback] = useState("");
  const [engine, setEngine] = useState("");
  const [size, setSize] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const target = input.model === "auto" ? models.find((m) => m !== "auto" && m !== "local") : input.model;
  const remote = !localOnly && target && target !== "local" ? target : undefined;
  const lastFeature = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    async function plan() {
      const { prompt, style, sheet } = input;
      if (remote) {
        try {
          const result = await generateStream(
            {
              task: "brief",
              model: remote,
              prompt,
              style,
              sheet: sheet ? { columns: sheet.columns, rows: [], filename: "" } : undefined,
            },
            AbortSignal.any([signal, AbortSignal.timeout(35000)]),
            (text) => {
              if (!signal.aborted) setSize(text.length);
            },
          );
          if (signal.aborted) return;
          setBrief(readBrief(result));
          setEngine(modelName(remote));
          return;
        } catch (e) {
          if (signal.aborted) return;
          const reason =
            (e as Error).name === "TimeoutError"
              ? "模型规划超过 35 秒"
              : (e as Error).name === "ZodError" || e instanceof SyntaxError
                ? "模型返回的方案格式不完整"
                : "模型规划暂不可用";
          setFallback(reason + "，已切换到端侧草案。");
        }
      }
      try {
        const scores = await infer(prompt, signal);
        if (signal.aborted) return;
        const draft = planApp({ prompt, style, scores: scores ?? {}, sheet });
        setEngine(scores ? "端侧草案" : "本机规则草案");
        setBrief(outlineFromPlan(draft.plan));
      } catch {
        if (!signal.aborted) setError("暂时无法整理这个需求。可以精简后重试，或返回直接生成。");
      }
    }
    // Avoid duplicate provider calls in StrictMode and after a quick dismissal.
    const task = setTimeout(() => void plan(), 0);
    return () => {
      clearTimeout(task);
      ctrl.abort();
    };
  }, [input, remote, attempt]);
  function retry(local = false) {
    setLocalOnly(local);
    setAttempt((v) => v + 1);
    setSize(0);
    setBrief(undefined);
    setFallback("");
    setError("");
    setAnswers([]);
    setEngine("");
  }
  function change(patch: Partial<Brief>) {
    if (!brief) return;
    setBrief({ ...brief, ...patch });
    setDirty(true);
    setConfirm(false);
  }
  function dismiss() {
    if (dirty && !confirm) setConfirm(true);
    else if (!dirty) close();
  }
  const prompt = brief ? buildBriefPrompt(request, brief, answers, extra) : "";
  const problem = brief
    ? !request.trim()
      ? "请保留核心需求"
      : !brief.title.trim()
        ? "请填写应用名称"
        : !brief.goal.trim()
          ? "请简述目标"
          : !brief.features.some((f) => f.trim())
            ? "请至少保留一项功能"
            : !brief.design.trim()
              ? "请填写页面风格"
              : prompt.length > LIMITS.prompt
                ? "方案超出 " + (prompt.length - LIMITS.prompt) + " 字，请精简"
                : ""
    : "";
  return (
    <Modal title="应用方案" className="plan-dialog" onClose={dismiss}>
      {!brief ? (
        <div className="modal-body plan-wait">
          <div className="plan-orb">{error ? <FilePenLine /> : <Spinner size={24} />}</div>
          <h3 role="status">
            {error || (remote && !fallback ? "正在整理需求与功能" : "正在匹配本机功能")}
          </h3>
          <p>
            {error
              ? input.prompt.slice(0, 150)
              : remote && !fallback
                ? modelName(remote) + (size ? " · 已收到 " + size + " 字" : " · 仅生成方案，暂不创建项目")
                : "将用内置功能整理一份可编辑的草案"}
          </p>
          {input.sheet && remote && !error && <small>本次规划只读取列名，不发送表格内容。</small>}
          <div>
            <button className="secondary" onClick={close}>
              {error ? "返回修改" : "取消"}
            </button>
            {error ? (
              <button className="primary" onClick={() => retry()}>
                <RotateCw size={15} />
                重试
              </button>
            ) : remote && !fallback ? (
              <button className="plain" onClick={() => retry(true)}>
                改用端侧草案
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="modal-body plan-content">
            <div className="plan-credit">
              <Sparkles size={15} />
              <strong>{engine}</strong>
              <span>可编辑 · 尚未创建项目</span>
            </div>
            {!!fallback && (
              <div className="plan-warning" role="status">
                {fallback}
                {!dirty && <button onClick={() => retry()}>重试模型</button>}
              </div>
            )}
            {!remote || fallback ? (
              <div className="plan-local-note">
                端侧可组合常用功能。
                {input.model === "local" ? "复杂交互建议切换大模型。" : "按方案生成仍使用所选模型。"}
              </div>
            ) : null}
            <details
              className="plan-original"
              open={request.length > LIMITS.prompt - 600 || !request.trim() || undefined}
            >
              <summary>
                原始需求<span>{request}</span>
              </summary>
              <textarea
                rows={3}
                aria-label="原始需求"
                value={request}
                maxLength={LIMITS.prompt}
                onChange={(e) => {
                  setRequest(e.target.value);
                  setDirty(true);
                }}
              />
            </details>
            <label>
              应用名称
              <input
                value={brief.title}
                maxLength={60}
                onChange={(e) => change({ title: e.target.value })}
              />
            </label>
            <label>
              核心目标
              <textarea
                value={brief.goal}
                maxLength={260}
                rows={2}
                onChange={(e) => change({ goal: e.target.value })}
              />
            </label>
            <section>
              <div className="plan-head">
                <strong>主要功能</strong>
                <button
                  onClick={() => {
                    change({ features: [...brief.features, ""] });
                    requestAnimationFrame(() => lastFeature.current?.focus());
                  }}
                  disabled={brief.features.length >= 10}
                >
                  <Plus size={14} />
                  添加功能
                </button>
              </div>
              {brief.features.map((f, i) => (
                <div className="plan-item" key={i}>
                  <span>{i + 1}</span>
                  <input
                    ref={i === brief.features.length - 1 ? lastFeature : undefined}
                    value={f}
                    maxLength={180}
                    placeholder="希望用户能做什么？"
                    aria-label={"功能 " + (i + 1)}
                    onChange={(e) =>
                      change({ features: brief.features.map((v, n) => (n === i ? e.target.value : v)) })
                    }
                  />
                  <IconButton
                    label={"移除功能 " + (i + 1)}
                    disabled={brief.features.length === 1}
                    onClick={() => change({ features: brief.features.filter((_, n) => n !== i) })}
                  >
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              ))}
            </section>
            <label>
              页面风格
              <textarea
                rows={2}
                value={brief.design}
                maxLength={240}
                onChange={(e) => change({ design: e.target.value })}
              />
            </label>
            {brief.questions.map(({ label, choices }, i) => (
              <fieldset key={i}>
                <legend>
                  {label} <small>可选</small>
                </legend>
                {choices.map((v) => (
                  <button
                    key={v}
                    aria-pressed={answers[i] === v}
                    onClick={() => {
                      const copy = [...answers];
                      copy[i] = answers[i] === v ? undefined : v;
                      setAnswers(copy);
                      setDirty(true);
                    }}
                  >
                    {answers[i] === v && <Check size={14} />}
                    {v}
                  </button>
                ))}
              </fieldset>
            ))}
            <label>
              补充说明
              <textarea
                rows={2}
                value={extra}
                placeholder="可选，例如不需要示例数据"
                maxLength={800}
                onChange={(e) => {
                  setExtra(e.target.value);
                  setDirty(true);
                }}
              />
            </label>
            {input.sheet && (
              <span className="plan-local-note">
                将保留原表格 · {input.sheet.filename} · {input.sheet.rows.length} 行
              </span>
            )}
          </div>
          {confirm ? (
            <div className="modal-actions plan-foot">
              <span>放弃本次修改？</span>
              <button className="secondary" onClick={close}>
                放弃修改
              </button>
              <button className="primary" onClick={() => setConfirm(false)}>
                继续编辑
              </button>
            </div>
          ) : (
            <>
              {problem && (
                <div className="plan-error" role="alert">
                  {problem}
                </div>
              )}
              <div className="modal-actions plan-foot">
                <span>
                  {prompt.length} / {LIMITS.prompt} 字
                </span>
                <button className="secondary" disabled={!!problem} onClick={() => accept(prompt, false)}>
                  填入输入框
                </button>
                <button className="primary" disabled={!!problem} onClick={() => accept(prompt, true)}>
                  <Sparkles size={16} />
                  按方案生成
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
