import { useEffect, useState, useRef } from "react";
import {
  Check,
  ChevronRight,
  FilePenLine,
  Plus,
  Sparkles,
  Trash2,
  RotateCw,
  ListChecks,
  MoveRight,
} from "lucide-react";
import { LIMITS } from "../../lib/domain/blueprint";
import {
  buildBriefPrompt,
  choiceAnswers,
  recommendedAnswers,
  confirmBrief,
  outlineFromPlan,
  readBrief,
  type Brief,
} from "../../lib/agent/brief";
import type { ApprovedBrief } from "../../lib/domain/brief";
import { infer } from "../../lib/agent/semantic";
import { planApp } from "../../lib/agent/planner";
import { rankIntents } from "../../lib/agent/router";
import { localGap } from "../../lib/agent/coverage";
import { generateStream } from "../api";
import { type BuildInput, modelName } from "../ui/Composer";
import { Modal, IconButton, Spinner } from "../ui/common";
import "./plan.css";

interface Props {
  input: BuildInput;
  models: string[];
  enableTrial?: () => void;
  close: () => void;
  accept: (text: string, build: boolean, brief?: ApprovedBrief, model?: string) => void;
}

export default function PlanDialog({ input, models, close, accept, enableTrial }: Props) {
  const [request, setRequest] = useState(input.prompt);
  const [brief, setBrief] = useState<Brief>();
  const [answers, setAnswers] = useState<string[][]>([]);
  const [review, setReview] = useState(false);
  const [extra, setExtra] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [fallback, setFallback] = useState("");
  const [engine, setEngine] = useState("");
  const [size, setSize] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [useRemote, setUseRemote] = useState(input.model !== "local");
  const target = input.model === "auto" ? models.find((m) => m !== "auto" && m !== "local") : input.model;
  const remoteTarget =
    target && target !== "local" && models.includes(target)
      ? target
      : models.find((m) => m !== "auto" && m !== "local");
  const remote = !localOnly && useRemote && remoteTarget ? remoteTarget : undefined;
  const [localMismatch, setLocalMismatch] = useState("");
  const buildModel =
    localOnly || !remoteTarget
      ? "local"
      : input.model === "local" && remote && !fallback
        ? "auto"
        : input.model;
  function installBrief(next: Brief) {
    setBrief(next);
    setAnswers(recommendedAnswers(next));
  }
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
          installBrief(readBrief(result));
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
        const top = rankIntents(prompt, scores ?? {})[0];
        const recordCue = /记录|登记|日志|评分|字段|冲煮|配方|追踪|tracker|log/i.test(prompt);
        const draft = planApp({ prompt, style, scores: scores ?? {}, sheet });
        const weakMatch =
          !top.explicit &&
          recordCue &&
          (["recipes", "shop", "gallery", "picker"].includes(top.kind) ||
            (top.semantic < 0.62 &&
              draft.plan.sections[0].kind === "generic" &&
              draft.plan.sections[0].fields.length <= 2));
        setLocalMismatch(
          sheet
            ? ""
            : localGap(prompt) || (weakMatch ? "端侧只识别出相近的功能，请核对下面的字段与操作。" : ""),
        );
        setEngine(scores ? "端侧草案" : "本机规则草案");
        installBrief(outlineFromPlan(draft.plan, prompt));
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
    setLocalMismatch("");
    setLocalOnly(local);
    setUseRemote(!local);
    setAttempt((v) => v + 1);
    setSize(0);
    setBrief(undefined);
    setFallback("");
    setError("");
    setAnswers([]);
    setReview(false);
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
  const choices = brief ? choiceAnswers(brief, answers) : [];
  const ask = !!brief?.questions.length && !review;
  const prompt = brief ? buildBriefPrompt(request, brief, choices, extra) : "";
  const additions = (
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
  );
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
    <Modal
      title={ask ? "确认需求" : brief ? "审核应用方案" : "应用方案"}
      className="plan-dialog"
      onClose={dismiss}
    >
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
          <div key={ask ? "questions" : "review"} className="modal-body plan-content">
            <div className="plan-credit">
              <Sparkles size={15} />
              <strong>{engine}</strong>
              <span className="plan-steps">
                {!!brief.questions.length && (
                  <>
                    <b className={ask ? "active" : ""}>确认需求</b>
                    <ChevronRight size={13} />
                  </>
                )}
                <b className={!ask ? "active" : ""}>审核方案</b>
                <ChevronRight size={13} />
                <b>生成应用</b>
              </span>
            </div>
            {!!fallback && (
              <div className="plan-warning" role="status">
                {fallback}
                {!dirty && <button onClick={() => retry()}>重试模型</button>}
              </div>
            )}
            {!remote || fallback ? (
              <div className={"plan-local-note" + (localMismatch ? " is-mismatch" : "")}>
                {localMismatch ||
                  (buildModel === "local"
                    ? "端侧可组合常用功能，需求与数据留在本机。"
                    : "此为端侧草案，按方案生成仍使用所选模型。")}
                {localMismatch && !remoteTarget && enableTrial && (
                  <button type="button" className="plan-switch" onClick={enableTrial}>
                    启用智能模式
                  </button>
                )}
                {localMismatch && input.model === "local" && remoteTarget && (
                  <button type="button" className="plan-switch" onClick={() => retry(false)}>
                    改用智能生成出方案
                  </button>
                )}
              </div>
            ) : null}
            {ask ? (
              <>
                <div className="plan-intent">
                  <h3>{brief.title}</h3>
                  <p>{brief.goal}</p>
                </div>
                <p className="plan-recommendation">
                  已勾选推荐方案，可更改或再次点击取消。确认后才会生成。
                </p>
                {brief.questions.map(({ label, choices: options, multiple }, i) => (
                  <fieldset key={i} className="plan-decision">
                    <legend>
                      {label} <small>{multiple ? "可多选" : "单选"}</small>
                    </legend>
                    {options.map((v) => {
                      const selected = answers[i]?.includes(v) ?? false;
                      return (
                        <button
                          type="button"
                          key={v}
                          aria-pressed={selected}
                          onClick={() => {
                            const copy = answers.slice(),
                              prev = copy[i] ?? [];
                            copy[i] = selected
                              ? prev.filter((a) => a !== v)
                              : multiple
                                ? [...prev, v]
                                : [v];
                            setAnswers(copy);
                            setDirty(true);
                            setConfirm(false);
                          }}
                        >
                          <i className={multiple ? "multi" : ""}>{selected && <Check size={12} />}</i>
                          {v}
                        </button>
                      );
                    })}
                  </fieldset>
                ))}
                {additions}
              </>
            ) : (
              <>
                {!!brief.questions.length && (
                  <section className="plan-picked">
                    <div className="plan-head">
                      <strong>关键选择</strong>
                      <button onClick={() => setReview(false)}>重新选择</button>
                    </div>
                    {choices.some(Boolean) ? (
                      choices.map(
                        (answer, i) =>
                          answer && (
                            <p key={i}>
                              <small>{brief.questions[i].label}</small>
                              {answer}
                            </p>
                          ),
                      )
                    ) : (
                      <p>按需求和已有功能规划，未额外指定选项。</p>
                    )}
                  </section>
                )}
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
                          change({
                            features: brief.features.map((v, n) => (n === i ? e.target.value : v)),
                          })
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
                {additions}
                <section className="plan-validation">
                  <ListChecks size={17} />
                  <div>
                    <strong>生成后逐项试用</strong>
                    <p>
                      方案会保存在项目里。Kite
                      检查代码与页面启动，你可以对照功能清单试用，在有问题的条目上继续提出修改。
                    </p>
                  </div>
                </section>
              </>
            )}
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
          ) : ask ? (
            <div className="modal-actions plan-foot">
              <span>不确定的选项可以跳过</span>
              <button className="secondary" onClick={dismiss}>
                返回
              </button>
              <button className="primary" onClick={() => setReview(true)}>
                查看方案
                <MoveRight size={16} />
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
                {localMismatch && input.model === "local" && remoteTarget ? (
                  <>
                    <button
                      className="plain plan-keep-local"
                      disabled={!!problem}
                      onClick={() =>
                        accept(
                          prompt,
                          true,
                          confirmBrief(request, brief, answers, extra, engine),
                          "local",
                        )
                      }
                    >
                      仍用相近模板生成
                    </button>
                    <button className="primary plan-switch-primary" onClick={() => retry(false)}>
                      <Sparkles size={16} />
                      改用智能生成出方案
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="secondary"
                      disabled={!!problem}
                      onClick={() => accept(prompt, false, undefined, buildModel)}
                    >
                      填入输入框
                    </button>
                    <button
                      className="primary"
                      disabled={!!problem}
                      onClick={() =>
                        accept(
                          prompt,
                          true,
                          confirmBrief(request, brief, answers, extra, engine),
                          buildModel,
                        )
                      }
                    >
                      <Sparkles size={16} />
                      按方案生成
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
