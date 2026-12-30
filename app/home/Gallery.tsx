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

const cats = ["全部", "效率工具", "生活方式", "展示网站", "趣味互动"];
function Thumbnail({ kind }: { kind: Kind }) {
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
              轻记账
            </span>
            <b>
              <Plus />
              记一笔
            </b>
          </div>
          <div className="budget-row">
            <div>
              账户结余<strong>¥ 7,245.00</strong>
            </div>
            <div>
              收入<strong>¥ 10,150.00</strong>
            </div>
            <div>
              支出<strong>¥ 2,905.00</strong>
            </div>
          </div>
          <div className="budget-panels">
            <div>
              <b>月度收支</b>
              <div className="histogram">
                {[4, 6, 4, 7, 4.7, 6.3, 8.7, 5.5, 7, 8.3, 6, 7.5].map((h, i) => (
                  <i key={i} style={{ height: h + "cqw" }} />
                ))}
              </div>
            </div>
            <div>
              <b>支出分类</b>
              <div className="donut" />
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
          {["待开始", "进行中", "已完成"].map((x, i) => (
            <div key={x}>
              <span>{x}</span>
              {[0, 1].map((j) => (
                <div className="kan-card" key={j}>
                  <small>{["设计", "开发", "调研"][i]}</small>
                  <b>
                    {
                      [
                        "收集用户反馈",
                        "设计移动端界面",
                        "确定产品配色",
                        "整理发布清单",
                        "测试交互流程",
                        "编写文档",
                      ][j * 3 + i]
                    }
                  </b>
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
