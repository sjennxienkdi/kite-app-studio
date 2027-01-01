import { useState } from "react";
import { browserDemo } from "../mode";
import {
  BookOpen,
  Box,
  CheckSquare,
  RefreshCw,
  PanelsTopLeft,
  ShoppingBag,
  NotebookPen,
  Dices,
  Palette,
  PanelsTopLeft as WindowIcon,
  Sprout,
  Columns3,
  Wallet,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { Topbar } from "../ui/common";
import { Composer, type Prefs, type BuildInput } from "../ui/Composer";
import { Gallery } from "./Gallery";
import { ideas, type Sample } from "./samples";

const icons: Record<string, LucideIcon> = {
  cube: Box,
  tasks: CheckSquare,
  wallet: Wallet,
  focus: Timer,
  gallery: PanelsTopLeft,
  habit: Sprout,
  kanban: Columns3,
  book: BookOpen,
  memory: WindowIcon,
  shop: ShoppingBag,
  note: NotebookPen,
  clock: Dices,
  brush: Palette,
};

function Plane() {
  return (
    <svg viewBox="0 0 207 103" fill="none" className="paper-plane" aria-hidden="true">
      <path
        d="M4 98C26 64 84 56 88 73C92 93 42 91 66 66C80 52 103 48 134 45"
        stroke="#4786e3"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeDasharray="5.4 6"
      />
      <g className="plane-body" strokeLinejoin="round">
        <path d="M116 24 196 6 150 68l-3-23Z" fill="#4989ed" />
        <path d="m116 24 80-18-51 33Z" fill="#fff" stroke="#8ab6f4" />
        <path d="m145 39 51-33-41 39-5 23Z" fill="#90c4ff" />
        <path d="m150 68 11-24 7 10Z" fill="#346ee3" />
        <path d="M155 45 196 6l-18 57Z" fill="#f5fbff" stroke="#85b5fb" />
      </g>
    </svg>
  );
}
interface Props {
  prefs: Prefs;
  onProjects: () => void;
  onHelp: () => void;
  onSample: (s: Sample) => void;
  onBuild: (input: BuildInput) => void;
  draft: string;
  setDraft: (text: string) => void;
}
export function Home({ prefs, onProjects, onHelp, onSample, onBuild, draft, setDraft }: Props) {
  const [batch, setBatch] = useState(0);
  return (
    <main className="home">
      <section className="sky">
        <div className="scenery" />
        <Topbar onHelp={onHelp} onProjects={onProjects} />
        <div className="hero">
          <div className="hero-copy">
            <h1>
              今天，想做点<span>什么</span>？<Plane />
            </h1>
            <p className={prefs.trial ? "trial-line" : undefined}>
              {prefs.trial ? (
                <>
                  {prefs.model !== "local" && prefs.models.length
                    ? "智能模式已启用 · 项目保存在当前浏览器"
                    : prefs.trial.availability === "exhausted" || prefs.trial.availability === "limited"
                      ? "智能额度已用完 · 端侧仍可用"
                      : prefs.trial.availability === "offline"
                        ? "智能服务离线 · 端侧仍可用"
                        : "端侧生成常用应用"}
                  {prefs.model === "local" && (
                    <button
                      type="button"
                      className="trial-open"
                      onClick={() =>
                        prefs.models.length ? prefs.setModel("auto") : prefs.trial?.enable()
                      }
                    >
                      {prefs.trial.availability === "offline"
                        ? "重新连接"
                        : prefs.trial.availability === "limited" ||
                            prefs.trial.availability === "exhausted"
                          ? "体验说明"
                          : "启用智能模式"}
                    </button>
                  )}
                  {prefs.models.length > 0 && (
                    <button type="button" className="trial-open" onClick={prefs.trial.disable}>
                      结束授权
                    </button>
                  )}
                </>
              ) : browserDemo ? (
                "端侧 AI 生成应用，项目只保存在当前浏览器"
              ) : (
                "说出你的想法，让 AI 生成可交互的应用"
              )}
            </p>
          </div>
          <Composer draft={draft} setDraft={setDraft} prefs={prefs} onSubmit={onBuild} />
          <div className="ideas" aria-label="需求灵感">
            {ideas[batch].map(({ icon, label, text }, i) => {
              const Icon = icons[icon];
              return (
                <button
                  key={label}
                  type="button"
                  className={"idea c" + i}
                  onClick={() => {
                    setDraft(text);
                    document.querySelector<HTMLTextAreaElement>("#idea")?.focus({ preventScroll: true });
                  }}
                >
                  <Icon />
                  {label}
                </button>
              );
            })}
            <button
              className="switch-ideas"
              type="button"
              onClick={() => setBatch((x) => (x + 1) % ideas.length)}
            >
              <RefreshCw size={15} />
              <span>换一批</span>
            </button>
          </div>
        </div>
      </section>
      <Gallery onSample={onSample} />
    </main>
  );
}
