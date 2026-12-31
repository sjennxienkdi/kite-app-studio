import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  Check,
  FileDiff,
  MessageSquareText,
  PanelsTopLeft,
  Search,
  X,
} from "lucide-react";
import { Modal, IconButton, Spinner } from "../ui/common";
import { Preview } from "../ui/Preview";
import { formatTime } from "../home/Projects";
import type { Revision } from "../../lib/domain/blueprint";
import { compile } from "../../lib/renderer";
import { versionMatches, compareVersions, type DiffBlock } from "./history";
import "./history.css";

function SourceBlock({ block }: { block: DiffBlock }) {
  const sign = block.kind === "add" ? "+" : block.kind === "remove" ? "−" : " ";
  const code = (
    <div className={"diff-block " + block.kind}>
      <small>
        {sign}
        {block.start}
      </small>
      <pre>{block.text}</pre>
    </div>
  );
  return block.kind === "same" && block.count > 5 ? (
    <details className="diff-fold">
      <summary>展开 {block.count} 行相同内容</summary>
      {code}
    </details>
  ) : (
    code
  );
}
function Comparison({ before, after }: { before: Revision; after: Revision }) {
  const a = useMemo(() => compile(before.output), [before]);
  const b = useMemo(() => compile(after.output), [after]);
  const delta = useMemo(() => compareVersions(a, b), [a, b]);
  const [old, setOld] = useState(false);
  if (!delta)
    return (
      <div className="large-diff">
        <p>代码改动较多，已切换为完整源码查看。</p>
        <button onClick={() => setOld(!old)}>{old ? "查看所选版本" : "查看对比版本"}</button>
        <pre>{old ? a : b}</pre>
      </div>
    );
  if (!delta.blocks.length)
    return (
      <div className="empty">
        <Check size={26} />
        两个版本的代码一致
      </div>
    );
  return (
    <section className="revision-diff" aria-label="源码差异">
      <div>
        <FileDiff size={15} />
        index.html <b>新增 {delta.added} 行</b>
        <em>移除 {delta.removed} 行</em>
      </div>
      <div className="diff-scroll">
        {delta.blocks.map((block, i) => (
          <SourceBlock block={block} key={i} />
        ))}
      </div>
    </section>
  );
}

export default function HistoryPanel({
  versions,
  index,
  choose,
  busy,
  blocked,
  close,
  restore,
  jump,
}: {
  versions: Revision[];
  index: number;
  choose: (id: string) => void;
  busy: boolean;
  blocked: boolean;
  close: () => void;
  restore: () => void;
  jump: (version: Revision) => void;
}) {
  const [query, setQuery] = useState("");
  const [compare, setCompare] = useState(false);
  const [base, setBase] = useState<number>();
  const results = versionMatches(versions, query);
  const current = index === versions.length - 1;
  const selected = versions[index];
  const other = base !== undefined && base !== index ? base : index > 0 ? index - 1 : 1;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!query) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index, query]);
  const html = useMemo(() => compile(selected.output), [selected]);
  return (
    <Modal
      title="版本历史"
      onClose={() => {
        if (!busy) close();
      }}
      className="version-dialog"
    >
      <div className="versions-layout">
        <aside className="version-navigation">
          <div className="version-search">
            <Search size={16} />
            <input
              placeholder="搜需求、回复或版本号"
              aria-label="搜索版本"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <IconButton label="清空版本搜索" onClick={() => setQuery("")}>
                <X />
              </IconButton>
            )}
          </div>
          <div className="history-list">
            {results.map(({ revision: v, index: i }) => (
              <button
                key={v.id}
                ref={index === i ? ref : undefined}
                aria-pressed={i === index}
                onClick={() => {
                  choose(v.id);
                  setBase(undefined);
                }}
                disabled={busy}
              >
                <span>
                  <strong>版本 {i + 1}</strong>
                  {v === versions.at(-1) && <em>当前</em>}
                  <small>{formatTime(v.created)}</small>
                </span>
                <span>{v.request}</span>
              </button>
            ))}
            {!results.length && <p>没有匹配的记录</p>}
          </div>
        </aside>
        <section className="version-detail">
          <div className="version-bar">
            <div className="version-switch">
              <button aria-pressed={!compare} onClick={() => setCompare(false)}>
                <PanelsTopLeft size={15} />
                预览
              </button>
              <button
                aria-pressed={compare}
                onClick={() => setCompare(true)}
                disabled={versions.length < 2}
              >
                <FileDiff size={15} />
                对比代码
              </button>
            </div>
            {compare ? (
              <div className="compare-from">
                <select
                  aria-label="基准版本"
                  value={other}
                  onChange={(e) => setBase(Number(e.target.value))}
                >
                  {versions.map(
                    (v, i) =>
                      i !== index && (
                        <option value={i} key={v.id}>
                          v{i + 1}
                        </option>
                      ),
                  )}
                </select>
                <span>→ v{index + 1}</span>
              </div>
            ) : (
              <span>v{index + 1}</span>
            )}
            <button
              className="message-jump"
              disabled={busy}
              onClick={() => jump(selected)}
              aria-label="定位到这条对话"
              title="定位到这条对话"
            >
              <MessageSquareText size={16} />
              <span>定位对话</span>
            </button>
          </div>
          {compare ? (
            <Comparison
              key={selected.id + versions[other].id}
              before={versions[other]}
              after={selected}
            />
          ) : (
            <div className="history-frame">
              <Preview html={html} key={selected.id} label={"版本 " + (index + 1) + " 预览"} />
            </div>
          )}
        </section>
      </div>
      <div className="history-foot">
        <p>历史预览使用初始数据。恢复 v{index + 1} 会新增代码版本，保留当前应用数据。</p>
        <button className="primary" disabled={current || busy || blocked} onClick={restore}>
          {busy ? <Spinner size={16} /> : current ? <Check size={16} /> : <ArchiveRestore size={16} />}
          {current ? "当前版本" : "恢复为新版本"}
        </button>
      </div>
    </Modal>
  );
}
