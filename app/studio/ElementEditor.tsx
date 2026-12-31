import { useEffect, useMemo, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  CodeXml,
  CornerRightDown,
  Hand,
  MousePointer2,
  MousePointerClick,
  Sparkles,
  RotateCcw,
  X,
} from "lucide-react";
import { Modal, IconButton, Spinner } from "../ui/common";
import { Preview } from "../ui/Preview";
import { loadState } from "../state";
import { LIMITS, type StorageState, type Output } from "../../lib/domain/blueprint";
import {
  applyVisualRules,
  rulesCSS,
  selectionPrompt,
  type VisualProps,
  type PickedElement,
} from "../../lib/domain/visual";
import { applyCopy, textResolver } from "../../lib/domain/visualText";

type Pending = { element: PickedElement; similar: boolean; props: VisualProps; text?: string };
const labels: Record<string, string> = {
  h1: "主标题",
  h2: "标题",
  h3: "小标题",
  h4: "小标题",
  p: "段落",
  strong: "强调文字",
  small: "说明文字",
  img: "图片",
  button: "按钮",
  input: "输入框",
  textarea: "输入框",
  a: "链接",
  section: "区块",
  div: "容器",
  header: "页头",
  nav: "导航",
  span: "行内元素",
  article: "卡片",
  label: "标签",
  main: "页面内容",
  li: "列表项",
  aside: "侧栏",
};
const title = (target: PickedElement) => labels[target.tag] || target.tag;
const palette = ["#14213d", "#ffffff", "#2856db", "#7c3aed", "#087962", "#d94658"];
function ColorRow({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string | null;
  onChange: (v: string) => void;
}) {
  return (
    <div className="ve-color-row">
      <div>
        <strong>{name}</strong>
        <span>{value?.toUpperCase() || "透明"}</span>
      </div>
      <div className="ve-colors">
        {palette.map((color) => (
          <button
            key={color}
            aria-label={name + " " + color}
            title={color}
            aria-pressed={value === color}
            onClick={() => onChange(color)}
            style={{ background: color, color: color === "#ffffff" ? "#223044" : "white" }}
          >
            {value === color && <Check size={13} />}
          </button>
        ))}
        <label title={"自定义" + name}>
          <input
            type="color"
            value={value || "#ffffff"}
            aria-label={"自定义" + name}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}
function Range({
  name,
  value,
  min,
  max,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="ve-range">
      <span>
        <strong>{name}</strong>
        <span>{value} px</span>
      </span>
      <input
        aria-label={name}
        type="range"
        min={min}
        max={max}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function ElementEditor({
  id,
  output,
  html,
  onClose,
  apply,
  canSave,
  onDirty,
  onAsk,
  draftSize,
  switchModel,
}: {
  id: string;
  output: Output;
  html: string;
  onClose: () => void;
  canSave: boolean;
  onDirty: (dirty: boolean) => void;
  onAsk?: (value: string) => void;
  draftSize: number;
  switchModel: boolean;
  apply: (changed: Output, names: string[]) => Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<StorageState>();
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"pick" | "interact">("pick");
  const [target, setTarget] = useState<PickedElement | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [saving, setSaving] = useState(false);
  const [compare, setCompare] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const current = pending.find((item) => item.element.path === target?.path);
  const props = current?.props ?? {};
  const locate = useMemo(() => textResolver(output), [output]);
  const editable = target && locate(target);
  const copy = pending.flatMap((p) =>
    p.text !== undefined && p.text !== p.element.literal ? [{ element: p.element, text: p.text }] : [],
  );
  const invalid = copy.some((edit) => !edit.text.trim());
  const [all, setAll] = useState(false);
  const rules = useMemo(
    () =>
      pending
        .filter((p) => Object.keys(p.props).length)
        .map(({ element, similar, props }) => ({
          path: similar ? element.group : element.path,
          props,
        })),
    [pending],
  );
  const css = useMemo(() => rulesCSS(rules), [rules]);
  useEffect(() => {
    let alive = true;
    loadState(id)
      .then((data) => {
        if (alive) setSnapshot(data);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [id]);
  const dirty = !!rules.length || !!copy.length;
  useEffect(() => {
    onDirty(dirty || !!question.trim());
    return () => onDirty(false);
  }, [dirty, question, onDirty]);

  function select(next: PickedElement | null) {
    setMode("pick");
    setError("");
    setCompare(false);
    const saved = pending.find((change) => change.element.path === next?.path);
    setTarget(saved?.element ?? next);
    setAll(saved?.similar ?? false);
  }
  function change(update: VisualProps, similar = all, text = current?.text) {
    if (!target || saving) return;
    if (!current && pending.length === 5) {
      setError("每次可以修改 5 个元素。请先保存这组改动，或移除其中一个。");
      return;
    }
    setError("");
    setCompare(false);
    const patch = { element: target, similar, props: { ...props, ...update }, text };
    if (!Object.keys(patch.props).length && text === target.literal) {
      remove(target.path);
      return;
    }
    setPending((list) =>
      current ? list.map((item) => (item === current ? patch : item)) : [...list, patch],
    );
  }
  function remove(path: string) {
    setPending((list) => list.filter((item) => item.element.path !== path));
    setError("");
    setCompare(false);
    if (target?.path === path) setAll(false);
  }
  async function save() {
    if (saving || !canSave || !dirty || invalid) return false;
    setSaving(true);
    setError("");
    setCompare(false);
    try {
      const withCopy = applyCopy(output, copy);
      await apply(
        rules.length ? applyVisualRules(withCopy, rules) : withCopy,
        pending.map((p) => title(p.element)),
      );
      return true;
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
      return false;
    }
  }
  async function ask() {
    if (!onAsk || !target || !question.trim() || invalid || !canSave || saving) return;
    const value = selectionPrompt(
      target,
      all,
      editable ? (current?.text ?? target.literal) : undefined,
      question,
    );
    if (value.length + draftSize + (draftSize ? 2 : 0) > LIMITS.prompt) {
      setError("加上当前对话草稿后超过 3000 字，请先精简需求。");
      return;
    }
    if (dirty && !(await save())) return;
    onAsk(value);
  }
  function close() {
    if (saving) return;
    if (!pending.length && !question.trim()) onClose();
    else setDiscard(true);
  }
  return (
    <Modal title="点选编辑" onClose={close} className="ve-dialog">
      <div className="ve-grid">
        <div className="ve-stage">
          <div className="ve-toolbar">
            <div className="ve-mode">
              <button aria-pressed={mode === "pick"} onClick={() => setMode("pick")}>
                <MousePointer2 size={15} />
                点选
              </button>
              <button aria-pressed={mode === "interact"} onClick={() => setMode("interact")}>
                <Hand size={15} />
                试用
              </button>
            </div>
            <span>{mode === "pick" ? "点选想调整的元素" : "试用操作不会保存"}</span>
            <button
              className="ve-compare"
              disabled={!pending.length}
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              {compare ? "查看修改" : "对比原版"}
            </button>
          </div>
          <div className="ve-canvas">
            {snapshot ? (
              <Preview
                label="点选编辑预览"
                html={html}
                snapshot={snapshot}
                frozen={saving}
                onToast={setError}
                onProblem={setError}
                visual={{
                  mode,
                  path: target?.path,
                  css: compare ? "" : css,
                  select,
                  copy: compare
                    ? []
                    : copy.map(({ element, text }) => ({
                        path: element.path,
                        before: element.literal!,
                        after: text,
                      })),
                }}
              />
            ) : (
              <div className="waiting">{error || <Spinner />}</div>
            )}
          </div>
        </div>
        <aside className="ve-inspector">
          {pending.length > 0 && (
            <div className="ve-changes">
              <div>
                <strong>待保存</strong>
                <small>{pending.length} / 5</small>
              </div>
              <div className="ve-pins">
                {pending.map((item, i) => (
                  <div
                    key={item.element.path}
                    className={target?.path === item.element.path ? "selected" : ""}
                  >
                    <button
                      onClick={() => select(item.element)}
                      aria-label={"查看第 " + (i + 1) + " 处修改"}
                    >
                      {i + 1} · {title(item.element)}
                    </button>
                    <IconButton
                      label={"撤销第 " + (i + 1) + " 处修改"}
                      onClick={() => remove(item.element.path)}
                    >
                      <X />
                    </IconButton>
                  </div>
                ))}
              </div>
            </div>
          )}
          {!target ? (
            <div className="ve-empty">
              <div>
                <MousePointerClick size={29} />
              </div>
              <h3>从预览中选一个元素</h3>
              <p>试试点标题、按钮或卡片。样式会实时预览，可同时调整 5 个元素。</p>
              <small>
                <CornerRightDown size={14} />
                想打开其他页面？先切换到「试用」。
              </small>
            </div>
          ) : (
            <>
              <header className="ve-selected">
                <div>
                  <strong>{title(target)}</strong>
                  <code>
                    <CodeXml size={13} /> {target.tag}
                  </code>
                  {current && (
                    <button onClick={() => remove(target.path)}>
                      <RotateCcw size={13} />
                      重置
                    </button>
                  )}
                </div>
                {editable ? (
                  <label className="ve-copy">
                    文字内容
                    <input
                      aria-label="文字内容"
                      maxLength={editable.kind === "page" && editable.field === "title" ? 60 : 200}
                      value={current?.text ?? target.literal ?? ""}
                      onChange={(e) => change({}, all, e.target.value)}
                      placeholder="请输入文字"
                    />
                    {current?.text !== undefined && !current.text.trim() && <small>文字不能为空</small>}
                  </label>
                ) : (
                  <>
                    {target.label && <p>{target.label}</p>}
                    {target.tag === "button" && (
                      <small className="ve-note">
                        含图标或动态内容的按钮暂不支持直接改字，可用「让 AI 改这里」。
                      </small>
                    )}
                  </>
                )}
                {target.matches > 1 && (
                  <label className="ve-similar">
                    <input
                      type="checkbox"
                      checked={all}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAll(checked);
                        if (current) change({}, checked);
                      }}
                    />
                    同类元素共用样式（{target.matches} 个）
                  </label>
                )}
              </header>
              {onAsk && (
                <div className="ve-ask">
                  <button
                    className="ve-ask-open"
                    aria-expanded={asking}
                    onClick={() => setAsking((v) => !v)}
                  >
                    <Sparkles size={15} />让 AI 改这里
                  </button>
                  {asking && (
                    <>
                      <textarea
                        rows={3}
                        value={question}
                        maxLength={1500}
                        aria-label="点选修改需求"
                        onChange={(e) => {
                          setQuestion(e.target.value);
                          setError("");
                        }}
                        placeholder="例如，点这里后弹出确认框，保留撤销入口"
                      />
                      <small>
                        附带{all ? "同类元素" : "当前元素"}位置{editable ? "和静态文字" : ""}，
                        {switchModel ? "切到智能模式，" : ""}回到对话后再发送。
                        {output.type === "app" ? "生成后将转为自定义源码。" : ""}
                      </small>
                      <button
                        className="secondary"
                        onClick={() => void ask()}
                        disabled={saving || !canSave || !question.trim() || invalid}
                      >
                        {dirty ? "保存修改并填入对话" : "填入对话"}
                      </button>
                    </>
                  )}
                </div>
              )}
              <div className="ve-properties">
                <ColorRow
                  name="文字色"
                  value={props.color ?? target.color}
                  onChange={(v) => change({ color: v })}
                />
                <ColorRow
                  name="背景色"
                  value={props.backgroundColor ?? target.backgroundColor}
                  onChange={(v) => change({ backgroundColor: v })}
                />
                <Range
                  name="字号"
                  min={8}
                  max={128}
                  value={props.fontSize ?? target.fontSize}
                  onChange={(v) => change({ fontSize: v })}
                />
                <div className="ve-style">
                  <label>
                    字重
                    <select
                      aria-label="字重"
                      value={
                        props.fontWeight ??
                        String(Math.max(400, Math.min(800, Math.round(target.fontWeight / 100) * 100)))
                      }
                      onChange={(e) =>
                        change({ fontWeight: e.target.value as VisualProps["fontWeight"] })
                      }
                    >
                      <option value="400">常规</option>
                      <option value="500">中等</option>
                      <option value="600">半粗</option>
                      <option value="700">粗体</option>
                      <option value="800">特粗</option>
                    </select>
                  </label>
                  <div>
                    {(
                      [
                        ["left", "左对齐", AlignLeft],
                        ["center", "居中", AlignCenter],
                        ["right", "右对齐", AlignRight],
                      ] as const
                    ).map(([value, label, Icon]) => (
                      <IconButton
                        label={label}
                        key={value}
                        aria-pressed={(props.textAlign ?? target.textAlign) === value}
                        onClick={() => change({ textAlign: value })}
                      >
                        <Icon />
                      </IconButton>
                    ))}
                  </div>
                </div>
                <Range
                  name="圆角"
                  min={0}
                  max={160}
                  value={props.borderRadius ?? target.borderRadius}
                  onChange={(v) => change({ borderRadius: v })}
                />
              </div>
              <small className="ve-note">
                按页面结构定位。列表中单个位置的样式会随排序作用于该位置的新内容。
              </small>
            </>
          )}
        </aside>
      </div>
      {(!canSave || error) && (
        <p className="ve-problem" role="alert">
          {error || "预览数据已发生变化，请返回工作台加载最新数据后重试。"}
        </p>
      )}
      <footer className="modal-actions">
        {discard ? (
          <>
            <span>放弃未保存的修改？</span>
            <button className="plain" onClick={() => setDiscard(false)}>
              继续编辑
            </button>
            <button className="secondary" onClick={onClose}>
              放弃修改
            </button>
          </>
        ) : (
          <>
            <span>{compare ? "正在对比原版" : "修改仅在保存后生效"}</span>
            <button className="plain" onClick={close} disabled={saving}>
              取消
            </button>
            <button
              title={question.trim() ? "请先将点选需求填入对话或清空它" : undefined}
              className="primary"
              onClick={() => void save()}
              disabled={saving || !dirty || !canSave || invalid || !!question.trim()}
            >
              {saving ? <Spinner size={15} /> : <Check size={15} />}保存为新版本
            </button>
          </>
        )}
      </footer>
    </Modal>
  );
}
