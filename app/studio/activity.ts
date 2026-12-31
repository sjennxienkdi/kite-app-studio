import type { Activity } from "../../lib/domain/blueprint";
import type { Progress } from "./agent";

// A stream can emit thousands of deltas. Keep one event per contiguous phase,
// while preserving separate checks before and after a repair.
export function activityRecorder(now: () => number = Date.now) {
  let entered = now();
  const events: Activity[] = [];
  function close(time: number) {
    const previous = events.at(-1);
    if (previous)
      events[events.length - 1] = {
        ...previous,
        elapsed: Math.min(86_400_000, Math.max(0, Math.round(time - entered))),
      };
  }
  return {
    update(p: Progress) {
      const last = events.at(-1);
      const fresh = last?.step !== p.step;
      if (fresh) {
        const time = now();
        close(time);
        entered = time;
      }
      const event: Activity = fresh ? { step: p.step } : { ...last };
      if (p.pages) event.pages = p.pages;
      if (p.changes) event.changes = p.changes;
      if (p.route) event.route = p.route;
      const size = p.source?.length || p.outputSize;
      if (size && p.step !== "check") event.chars = Math.min(2_000_000, size);
      if (fresh) events.push(event);
      else events[events.length - 1] = event;
      return events.slice();
    },
    finish() {
      close(now());
      return events.slice();
    },
  };
}

export function durationLabel(ms: number) {
  if (ms < 100) return "< 0.1 秒";
  if (ms < 10000) return (ms / 1000).toFixed(1) + " 秒";
  const seconds = Math.floor(ms / 1000);
  return (seconds >= 60 ? Math.floor(seconds / 60) + " 分 " : "") + (seconds % 60) + " 秒";
}

export function describeStep(event: Activity, next?: Activity) {
  const chars = event.chars ? " · " + event.chars.toLocaleString() + " 字符" : "";
  switch (event.step) {
    case "understand":
      return "读取需求与项目上下文";
    case "plan":
      if (event.route === "custom") return "需要定制交互，转入编程";
      if (event.route === "fallback") return "模型未完成规划，改用端侧组合";
      return "规划页面、交互和数据结构";
    case "code":
      if (event.changes) return "应用 " + event.changes + " 处局部修改" + chars;
      return (event.pages ? "组合 " + event.pages + " 个页面" : "编写或修改 index.html") + chars;
    case "repair":
      return "根据诊断重新生成" + chars;
    case "check":
      return next?.step === "repair" ? "检查未通过，转入修复" : "校验脚本并在沙盒中试运行";
    case "save":
      return "写入本机项目与版本历史";
  }
}
