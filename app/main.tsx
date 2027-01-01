import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./ui/base.css";
import "./home/home.css";
import "./studio/studio.css";

type RecoveryState = { error?: Error };
class ChunkRecovery extends Component<{ children: ReactNode }, RecoveryState> {
  state: RecoveryState = {};
  static getDerivedStateFromError(error: Error): RecoveryState {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    if (/dynamically imported module|Loading chunk|failed to fetch/i.test(error.message))
      console.warn("Kite 版本已更新，懒加载模块需要刷新", info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    const stale = /dynamically imported module|Loading chunk|failed to fetch/i.test(
      this.state.error.message,
    );
    return (
      <main className="waiting app-recovery" role="alert">
        <h1>{stale ? "Kite 已更新" : "Kite 暂时无法打开"}</h1>
        <p>{stale ? "当前标签页还在使用旧版资源，请刷新后继续。" : "页面模块加载失败，请刷新重试。"}</p>
        <button className="primary" onClick={() => location.reload()}>
          刷新页面
        </button>
      </main>
    );
  }
}

// Let React.lazy reject into ChunkRecovery. Reloading unconditionally on
// preload errors can strand a tab in a loop while a build is being replaced.

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChunkRecovery>
      <App />
    </ChunkRecovery>
  </StrictMode>,
);
