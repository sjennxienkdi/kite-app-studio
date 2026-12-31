import { useEffect, useState } from "react";
import {
  Check,
  ChevronRight,
  CodeXml,
  CircleAlert,
  CircleStop,
  NotebookPen,
  Sparkles,
  ShieldCheck,
  Save,
  Wrench,
  ListChecks,
} from "lucide-react";
import type { Activity } from "../../lib/domain/blueprint";
import type { Progress } from "./agent";
import { describeStep, durationLabel } from "./activity";
import { Spinner } from "../ui/common";

export const stepNames = {
  understand: "理解需求",
  plan: "设计功能",
  code: "生成代码",
  repair: "修复问题",
  check: "启动检查",
  save: "保存版本",
};
const glyphs = {
  understand: Sparkles,
  plan: NotebookPen,
  code: CodeXml,
  check: ShieldCheck,
  save: Save,
  repair: Wrench,
};
export function AgentTimeline({
  events,
  mode = "saved",
}: {
  events?: Activity[];
  mode?: "live" | "saved" | "failed" | "stopped";
}) {
  const [open, setOpen] = useState(false);
  if (!events?.length) return null;
  const live = mode === "live";
  const elapsed = events.reduce((sum, e) => sum + (e.elapsed ?? 0), 0);
  return (
    <section className={"activity " + mode}>
      <button className="activity-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <ListChecks size={15} />
        <span>生成过程</span>
        <small>
          {events.length} 步{!live && " · " + durationLabel(elapsed)}
        </small>
        <ChevronRight size={14} />
      </button>
      {open && (
        <ol>
          {events.map((event, i) => {
            const final = i === events.length - 1;
            const problem = events[i + 1]?.step === "repair" || (final && mode === "failed");
            const Stopped = final && mode === "stopped";
            const Mark = final && live ? Spinner : problem ? CircleAlert : Stopped ? CircleStop : Check;
            return (
              <li key={i} className={final && live ? "active" : problem || Stopped ? "warn" : ""}>
                <span>
                  <Mark size={12} />
                </span>
                <div>
                  <strong>{stepNames[event.step]}</strong>
                  <small>
                    {final && live
                      ? "进行中"
                      : Stopped
                        ? "已停止"
                        : final && mode === "failed"
                          ? "未完成"
                          : event.elapsed !== undefined
                            ? durationLabel(event.elapsed)
                            : "已保存"}
                  </small>
                  <p>{describeStep(event, events[i + 1])}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
export function Duration({ start }: { start: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, [start]);
  return (
    <span>
      {Math.floor(seconds / 60) ? Math.floor(seconds / 60) + " 分 " : ""}
      {seconds % 60} 秒
    </span>
  );
}
export function BuildProgress({
  progress: p,
  events,
  start,
  code,
}: {
  progress: Progress;
  events: Activity[];
  start: number;
  code: () => void;
}) {
  const Icon = glyphs[p.step];
  const chars = p.source?.length ?? p.outputSize ?? 0;
  return (
    <div className="building">
      <div className="building-card">
        <div className="building-mark">
          <Icon size={32} />
          <span>
            <Spinner size={15} />
          </span>
        </div>
        <h2>
          {p.step === "repair"
            ? "正在修复应用"
            : p.name
              ? "正在构建「" + p.name + "」"
              : "正在构建你的应用"}
        </h2>
        <p role="status">{p.detail || "准备工作环境"}</p>
        <div className="pipeline" aria-label="实际执行步骤">
          {events.map((e, i) => {
            const active = i === events.length - 1;
            const Glyph = active ? Spinner : events[i + 1]?.step === "repair" ? CircleAlert : Check;
            return (
              <div key={i} className={active ? "active" : "done"}>
                <span>
                  <Glyph size={14} />
                </span>
                <small>{stepNames[e.step]}</small>
              </div>
            );
          })}
        </div>
        <div className="build-details">
          <Duration start={start} />
          {chars > 0 && <span>已接收 {chars.toLocaleString()} 字符</span>}
          {p.source && (
            <button onClick={code}>
              <CodeXml size={15} />
              查看生成代码
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
