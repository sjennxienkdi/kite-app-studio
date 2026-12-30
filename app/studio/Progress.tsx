import { useEffect, useState } from "react";
import { Check, CodeXml, Circle, NotebookPen, Sparkles, ShieldCheck, Save } from "lucide-react";
import type { Progress } from "./agent";
import { Spinner } from "../ui/common";

export const stepNames = {
  understand: "理解需求",
  plan: "设计功能",
  code: "生成代码",
  repair: "修复问题",
  check: "启动检查",
  save: "保存版本",
};
const order = ["understand", "plan", "code", "check", "save"] as const;
const labels = ["分析需求", "规划页面", "编写代码", "运行检查", "保存应用"];
const glyphs = [Sparkles, NotebookPen, CodeXml, ShieldCheck, Save];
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
  start,
  code,
}: {
  progress: Progress;
  start: number;
  code: () => void;
}) {
  const at = order.indexOf(p.step === "repair" ? "code" : p.step);
  const Icon = glyphs[at];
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
        <div className="pipeline">
          {order.map((s, i) => (
            <div key={s} className={i === at ? "active" : i < at ? "done" : ""}>
              <span>
                {i < at ? <Check size={15} /> : i === at ? <Spinner size={16} /> : <Circle size={8} />}
              </span>
              <small>{labels[i]}</small>
            </div>
          ))}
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
