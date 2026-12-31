import { useState } from "react";
import {
  Eye,
  Plus,
  Check,
  Clock4,
  ShoppingBag,
  Flower2,
  Pencil,
  Menu,
  GalleryVerticalEnd,
  PieChart,
  Sparkles,
  List,
  Play,
  RotateCcw,
} from "lucide-react";
import type { Kind } from "../../lib/domain/blueprint";
import { samples, type Sample } from "./samples";
import { makeSection } from "../../lib/agent/catalog";

// Covers share the same rows, labels and options as the playable samples.
const ledger = makeSection("ledger");
const board = makeSection("kanban");
const expenseRows = ledger.rows.filter((r) => r.flow === "支出");
const spending = expenseRows.reduce((sum, r) => sum + Number(r.amount), 0);
const income = ledger.rows.reduce((sum, r) => sum + (r.flow === "收入" ? Number(r.amount) : 0), 0);
const split = new Map<string, number>();
for (const row of expenseRows) {
  const name = String(row.category);
  split.set(name, (split.get(name) ?? 0) + Number(row.amount));
}
const bars = [...split].sort((a, b) => b[1] - a[1]);
const price = (v: number) =>
  "¥ " + v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const cats = ["全部", "效率工具", "生活方式", "展示网站", "趣味互动"];
function Thumbnail({ kind }: { kind: Kind }) {
  if (kind === "scene3d")
    return (
      <div className="shot scene3d-shot">
        <div className="shot-nav">
          <b>形构 · 3D</b>
          <span>场景工作台</span>
        </div>
        <div className="scene3d-mini-stage">
          <i className="mini-cube" />
          <i className="mini-sphere" />
          <i className="mini-cylinder" />
        </div>
        <div className="scene3d-mini-caption">参数化建模 · OBJ 导出</div>
      </div>
    );
  if (kind === "gallery")
    return (
      <div className="shot ocean">
        <div className="shot-nav">
          <b>WANDER</b>
          <span>
            Gallery　　 About　　 <Menu />
          </span>
        </div>
        <div className="display-serif">
          Wander<span>.</span>
        </div>
        <div className="shot-tag">A JOURNAL OF PLACES</div>
        <div className="tiny-line" />
        <span className="shot-count">01 &nbsp; / &nbsp; 03</span>
      </div>
    );
  if (kind === "ledger")
    return (
      <div className="shot budget">
        <div className="mock-window">
          <div className="budget-nav">
            <span>
              <PieChart />
              {ledger.title}
            </span>
            <b>
              <Plus />
              添加{ledger.item}
            </b>
          </div>
          <div className="budget-row">
            <div>
              结余<strong>{price(income - spending)}</strong>
            </div>
            <div>
              总收入<strong>{price(income)}</strong>
            </div>
            <div>
              总支出<strong>{price(spending)}</strong>
            </div>
            <div>
              月度预算<strong>{price(ledger.options.budget)}</strong>
            </div>
          </div>
          <div className="budget-panels">
            <div>
              <b>支出分布</b>
              <div className="histogram">
                {bars.map(([label, amount]) => (
                  <span key={label}>
                    <i style={{ height: Math.max(3, (amount / bars[0][1]) * 100) + "%" }} />
                    <small>{label}</small>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  if (kind === "focus")
    return (
      <div className="shot timer">
        <div className="shot-nav">
          <b>
            <Clock4 /> 暮色专注
          </b>
          <List />
        </div>
        <div className="timer-main">
          <small>专 注 时 间</small>
          <strong>25:00</strong>
          <div>
            <span>
              <Play /> 开始专注
            </span>
            <RotateCcw />
          </div>
        </div>
      </div>
    );
  if (kind === "shop")
    return (
      <div className="shot bready">
        <div className="shot-nav">
          <b>Bready.</b>
          <span>
            Menu　　 About　　 <ShoppingBag />
          </span>
        </div>
        <div className="bake-title">
          Freshly
          <br />
          baked<span>.</span>
        </div>
        <div className="bake-button">今日菜单</div>
      </div>
    );
  if (kind === "kanban")
    return (
      <div className="shot kanban">
        <div className="shot-nav">
          <b>
            <GalleryVerticalEnd /> 项目看板
          </b>
          <Plus />
        </div>
        <div className="kan-cols">
          {board.fields
            .find((f) => f.key === "stage")
            ?.options?.map((x) => (
              <div key={x}>
                <span>{x}</span>
                {board.rows
                  .filter((r) => r.stage === x)
                  .map((row) => (
                    <div className="kan-card" key={row.title}>
                      <small>
                        {row.priority} · {row.owner}
                      </small>
                      <b>{row.title}</b>
                      <i />
                    </div>
                  ))}
              </div>
            ))}
        </div>
      </div>
    );
  if (kind === "habit")
    return (
      <div className="shot habit">
        <div className="shot-nav">
          <b>
            <Flower2 /> 小满习惯
          </b>
          <Calendar />
        </div>
        <div className="week-mock">
          {["晨跑", "阅读 30 分钟", "喝水 8 杯", "早睡"].map((d, n) => (
            <div key={d}>
              <b>{d}</b>
              {Array.from({ length: 7 }, (_, i) => (
                <span key={i} className={i > 4 || (i + n) % 4 === 0 ? "off" : ""}>
                  <Check />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  if (kind === "memory")
    return (
      <div className="shot memory">
        <div className="memory-mock">
          {["🌿", "", "", "🌻", "", "🌷", "🌿", "", "", "🌻", "", "🍄"].map((s, i) => (
            <div className={s ? "" : "flipped"} key={i}>
              {s || <Flower2 />}
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className="shot sketch">
      <div className="sketch-pad">
        <svg viewBox="0 0 280 130" fill="none" strokeWidth="6" strokeLinecap="round">
          <path d="M38 58Q20 7 79 50T128 57T188 35Q205 49 196 54" stroke="#f49b61" />
          <path d="M60 103Q191 15 136 83T250 46" stroke="#6578db" />
          <path d="M87 97q20-24 30 5t48-6" stroke="#ee6a93" />
          <path d="M210 57q-37-57 7-35T236 66" stroke="#1aa88e" />
        </svg>
        <div>
          <Pencil />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
    </div>
  );
}
function Calendar() {
  return <span>本周</span>;
}
export function Gallery({ onSample }: { onSample: (sample: Sample) => void }) {
  const [category, setCategory] = useState(cats[0]);
  return (
    <section className="gallery" id="gallery">
      <div className="gallery-heading">
        <h2>
          灵感广场
          <svg width="26" height="23" viewBox="0 0 26 23" fill="none" aria-hidden="true">
            <path
              d="m3 13 2-9m6 12 8-10m-4 15 9-3"
              stroke="#4289fb"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>
        </h2>
        <div className="filters" aria-label="按分类筛选">
          {cats.map((c) => (
            <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="samples">
        {samples
          .filter((x) => category === cats[0] || category === x.category)
          .map((s) => (
            <button
              key={s.kind}
              className="sample-card"
              aria-label={"预览" + s.name}
              onClick={() => onSample(s)}
            >
              <div className="thumb" aria-hidden="true">
                <Thumbnail kind={s.kind} />
                <div className="sample-open">
                  <span>
                    <Eye size={17} />
                    体验应用
                  </span>
                </div>
              </div>
              <span className="card-name">
                {s.name}
                <small>{s.category}</small>
              </span>
            </button>
          ))}
      </div>
      <p className="gallery-tip">
        <Sparkles size={15} />
        选择喜欢的应用，打开后可以继续用 AI 修改
      </p>
    </section>
  );
}
