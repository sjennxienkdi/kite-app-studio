import { useEffect, useMemo, useState } from "react";
import { Check, Columns3, LayoutGrid, List, Paintbrush, RotateCcw, Table2 } from "lucide-react";
import { lookLabels } from "../../lib/agent/style";
import {
  looks,
  type Blueprint,
  type Section,
  type StorageState,
  type Art,
} from "../../lib/domain/blueprint";
import { compile } from "../../lib/renderer";
import { Modal, Spinner } from "../ui/common";
import { Preview } from "../ui/Preview";
import { loadState } from "../state";

const colors = ["#2263ee", "#7051d2", "#b34089", "#c84044", "#c86813", "#137960", "#117e94", "#27334a"];
const artwork: Record<Art, string> = { atlas: "海岛", dusk: "暮色", coast: "灯塔", bake: "烘焙" };
const layouts = [
  { id: "list", label: "列表", Icon: List },
  { id: "cards", label: "卡片", Icon: LayoutGrid },
  { id: "table", label: "表格", Icon: Table2 },
  { id: "board", label: "看板", Icon: Columns3 },
] as const;

type Props = {
  id: string;
  plan: Blueprint;
  onClose: () => void;
  onApply: (value: Blueprint) => Promise<void>;
};

export function Appearance({ id, plan, onClose, onApply }: Props) {
  const [draft, setDraft] = useState(plan);
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<StorageState>();
  const [snapshot, setSnapshot] = useState(plan);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const changed = JSON.stringify(plan) !== JSON.stringify(draft);
  const valid = draft.sections.every((s) => s.title.trim().length > 0);
  const page = draft.sections[index];
  const records = page.view !== "special";
  const hasArt = ["gallery", "landing", "shop", "focus"].includes(page.kind);
  const hasTheme = draft.sections.some((s) => !["focus", "gallery"].includes(s.kind));
  const canLayout = records && page.kind !== "habit";
  const initial = useMemo(
    () => (state ? { ...state, "kite:tab": JSON.stringify(page.id) } : undefined),
    [state, page.id],
  );
  const source = useMemo(() => compile({ type: "app", plan: snapshot }), [snapshot]);

  useEffect(() => {
    let live = true;
    loadState(id)
      .then((data) => {
        if (live) setState(data);
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    if (!valid) return;
    const timer = setTimeout(() => setSnapshot(draft), 160);
    return () => clearTimeout(timer);
  }, [draft, valid]);

  const setPage = (patch: Partial<Section>) =>
    setDraft((d) => ({
      ...d,
      name: index === 0 && patch.title !== undefined ? patch.title : d.name,
      sections: d.sections.map((section, i) => (i === index ? { ...section, ...patch } : section)),
    }));
  const options = (patch: Partial<Section["options"]>) =>
    setPage({ options: { ...page.options, ...patch } });
  const save = async () => {
    if (!valid || saving || !changed) return;
    setSaving(true);
    setError("");
    try {
      await onApply({
        ...draft,
        name: draft.name.trim(),
        sections: draft.sections.map((s) => ({ ...s, title: s.title.trim() })),
      });
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };
  return (
    <Modal
      title="调整外观"
      onClose={() => {
        if (!saving) onClose();
      }}
      className="design-dialog"
    >
      <div className="design-grid">
        <div className="design-fields">
          {draft.sections.length > 1 && (
            <label>
              正在编辑的页面
              <select
                aria-label="正在编辑的页面"
                value={index}
                onChange={(e) => setIndex(Number(e.target.value))}
              >
                {draft.sections.map((s, i) => (
                  <option key={s.id} value={i}>
                    {i + 1}. {s.title || "未命名"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            页面标题
            <input
              aria-label="页面标题"
              type="text"
              maxLength={60}
              value={page.title}
              onChange={(e) => setPage({ title: e.target.value })}
            />
          </label>
          {page.kind !== "focus" && (
            <label>
              简介
              <textarea
                aria-label="页面简介"
                rows={2}
                maxLength={200}
                value={page.subtitle}
                onChange={(e) => setPage({ subtitle: e.target.value })}
              />
            </label>
          )}
          {hasTheme && (
            <>
              <fieldset>
                <legend>整体风格</legend>
                <div className="design-looks">
                  {looks.map((look) => (
                    <button
                      key={look}
                      aria-pressed={draft.look === look}
                      onClick={() => setDraft({ ...draft, look })}
                    >
                      <span className={"swatch " + look} />
                      {lookLabels[look]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>
                  主题色 <small>{draft.accent.toUpperCase()}</small>
                </legend>
                <div className="colors">
                  {colors.map((color) => (
                    <button
                      key={color}
                      aria-label={"选择颜色 " + color}
                      style={{ backgroundColor: color }}
                      aria-pressed={draft.accent === color}
                      onClick={() => setDraft({ ...draft, accent: color })}
                    >
                      {draft.accent === color && <Check size={15} strokeWidth={3} />}
                    </button>
                  ))}
                  <label title="自定义颜色">
                    <Paintbrush size={14} />
                    <input
                      type="color"
                      value={draft.accent}
                      aria-label="自定义颜色"
                      onChange={(e) => setDraft({ ...draft, accent: e.target.value })}
                    />
                  </label>
                </div>
              </fieldset>
            </>
          )}
          {canLayout && (
            <fieldset>
              <legend>内容布局</legend>
              <div className="design-looks">
                {layouts
                  .filter(
                    (l) =>
                      l.id !== "board" ||
                      page.fields.some((f) => f.type === "select" && f.key === "stage"),
                  )
                  .map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      aria-pressed={page.view === id}
                      onClick={() => setPage({ view: id })}
                    >
                      <Icon size={16} />
                      {label}
                    </button>
                  ))}
              </div>
            </fieldset>
          )}
          {hasArt && (
            <fieldset>
              <legend>背景图片</legend>
              <div className="art-picker">
                {(Object.keys(artwork) as Art[]).map((art) => (
                  <button
                    key={art}
                    aria-pressed={page.options.art === art}
                    onClick={() => options({ art })}
                  >
                    <img src={"/art/" + art + ".webp"} alt="" />
                    {artwork[art]}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {records && (
            <fieldset>
              <legend>页面功能</legend>
              <div className="design-switches">
                {(
                  [
                    ["stats", "统计概览"],
                    ["search", "搜索"],
                    ["filter", "筛选排序"],
                    ["export", "CSV 导出"],
                    ["chart", "统计图表"],
                    ["compact", "紧凑排版"],
                  ] as const
                ).map(([name, label]) => (
                  <label key={name}>
                    <input
                      type="checkbox"
                      checked={page.options[name]}
                      onChange={(e) => options({ [name]: e.target.checked })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <button
            className="plain design-reset"
            disabled={!changed || saving}
            onClick={() => setDraft(plan)}
          >
            <RotateCcw size={15} />
            重置调整
          </button>
        </div>
        <div className="design-frame">
          {initial ? (
            <Preview html={source} label="外观预览" snapshot={initial} onProblem={setError} />
          ) : (
            !error && <Spinner />
          )}
        </div>
      </div>
      <div className="history-foot">
        <p className={error || !valid ? "design-error" : ""} role="status">
          {error || (!valid ? "请填写页面标题。" : "预览中的试用数据不会保存。")}
        </p>
        <div>
          <button className="plain" disabled={saving} onClick={onClose}>
            取消
          </button>
          <button className="primary" onClick={save} disabled={!changed || !valid || saving || !state}>
            {saving ? <Spinner /> : <Check size={16} />}保存外观
          </button>
        </div>
      </div>
    </Modal>
  );
}
