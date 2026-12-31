import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  FileText,
  MessageSquarePlus,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import type { ApprovedBrief } from "../../lib/domain/brief";
import type { InterfaceAudit } from "../../lib/renderer/sandbox";
import { IconButton, Spinner } from "../ui/common";
import { type SaveStatus } from "../ui/Preview";
import { type ReviewItem, inspectionPrompt, submitWarning } from "./review";

export function PlanCard({ brief, open = false }: { brief: ApprovedBrief; open?: boolean }) {
  return (
    <details className="brief-recap" open={open || undefined}>
      <summary>
        <FileText size={16} />
        <div>
          <strong>{brief.title}</strong>
          <small>已确认方案 · {brief.features.length} 项功能</small>
        </div>
        <ChevronRight size={16} />
      </summary>
      <div>
        <p>{brief.goal}</p>
        <ol>
          {brief.features.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ol>
        {brief.decisions.map((d, i) => (
          <p key={i}>
            <b>{d.question}</b> {d.answer}
          </p>
        ))}
        <p>
          <b>页面风格</b> {brief.design}
        </p>
        {brief.extra && (
          <p>
            <b>补充说明</b> {brief.extra}
          </p>
        )}
        <small>方案由 {brief.engine} 整理</small>
      </div>
    </details>
  );
}
export function ReviewPanel({
  items,
  checked,
  version,
  brief,
  ready,
  audit,
  status,
  runtime,
  writing,
  locked,
  onCheck,
  onDraft,
  onAction,
  onExport,
  onPreview,
}: {
  items: ReviewItem[];
  checked: string[];
  version: number;
  brief?: ApprovedBrief;
  ready: boolean;
  audit?: InterfaceAudit;
  status: SaveStatus;
  runtime: string;
  writing?: string;
  locked: boolean;
  onCheck: (item: ReviewItem, checked: boolean) => void;
  onDraft: (prompt: string) => boolean;
  onAction: (mode: "save" | "mobile") => void;
  onExport: () => void;
  onPreview: () => void;
}) {
  const [report, setReport] = useState("");
  const [details, setDetails] = useState("");
  const [override, setOverride] = useState("");
  const done = items.filter((item) => checked.includes(item.key)).length;
  const issue = runtime || (audit?.missingSubmit ? submitWarning : "");
  const item = items.find((i) => i.key === report);
  const openIssue = (what: string, description = "") => {
    setReport(what);
    setOverride(description);
    setDetails("");
  };
  if (report)
    return (
      <div className="lab-panel">
        <div className="lab-heading">
          <h3>提出修改</h3>
          <IconButton label="返回验收清单" onClick={() => setReport("")}>
            <X />
          </IconButton>
        </div>
        <div className="test-expected">
          <b>v{version} · 期望行为</b>
          <p>{item?.title || override}</p>
        </div>
        <label className="test-report">
          实际情况
          <textarea
            autoFocus
            rows={5}
            value={details}
            maxLength={700}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="例如，填完表单后只有取消按钮，无法保存。"
          />
        </label>
        <p className="lab-hint">只把你在这里填写的说明带入对话，请勿填写个人信息或密钥。</p>
        <button
          className="primary lab-full"
          disabled={!details.trim() || locked}
          onClick={() => {
            onDraft(inspectionPrompt(item?.title || override, details, version));
          }}
        >
          填入对话
          <ArrowUpRight size={15} />
        </button>
      </div>
    );
  return (
    <div className="lab-panel review-panel">
      <div className="lab-heading">
        <h3>版本验收</h3>
        <span>v{version}</span>
      </div>
      {brief && <PlanCard brief={brief} />}
      <section className="audit-block">
        <h4>预览检查</h4>
        <p>
          {runtime ? (
            <CircleAlert size={15} />
          ) : ready ? (
            <CircleCheck size={15} />
          ) : (
            <Spinner size={14} />
          )}
          {runtime ? "运行中出现错误" : ready ? "预览已启动" : "正在打开预览"}
        </p>
        {audit && (
          <p>
            <FileText size={15} />
            {audit.forms
              ? `当前可见内容有 ${audit.controls} 个按钮，${audit.forms} 个表单区域`
              : `当前首屏有 ${audit.controls} 个按钮，未见展开的表单区域，弹窗表单请打开后试用`}
          </p>
        )}
        <p>
          <span className={"status-dot " + status} />
          {
            {
              saved: "数据已同步",
              saving: "正在保存数据",
              error: "仍有数据未保存",
              outdated: "数据已在其他窗口更新",
            }[status]
          }
        </p>
        {issue && (
          <div className="audit-issue" role="status">
            {issue}
            <button
              onClick={() =>
                openIssue("issue", runtime ? "修复预览中的运行错误" : "补全保存入口，并给出操作结果")
              }
            >
              描述问题
              <ArrowUpRight size={13} />
            </button>
          </div>
        )}
        <small>只检查当前可见内容，不会替你操作按钮。</small>
      </section>
      <section className="manual-block">
        <div className="test-title">
          <h4>试用清单</h4>
          <b>
            {done} / {items.length}
          </b>
        </div>
        <progress value={done} max={items.length} aria-label="已试用通过的项目" />
        <p className="lab-hint">试用通过后勾选。每个版本单独记录。</p>
        <div className="test-rows">
          {items.map((row) => {
            const ok = checked.includes(row.key);
            return (
              <div className={"test-item" + (ok ? " is-done" : "")} key={row.key}>
                <button
                  className="test-check"
                  role="checkbox"
                  aria-checked={ok}
                  disabled={!!writing || !ready || locked}
                  onClick={() => onCheck(row, !ok)}
                >
                  <i>{writing === row.key ? <Spinner size={13} /> : ok && <Check size={13} />}</i>
                  <span>{row.title}</span>
                </button>
                {row.action && (
                  <IconButton
                    label={row.action === "save" ? "重载并核对数据" : "切到手机宽度"}
                    disabled={locked || !ready}
                    onClick={() => onAction(row.action!)}
                  >
                    {row.action === "save" ? <RefreshCw /> : <Smartphone />}
                  </IconButton>
                )}
                <IconButton
                  disabled={locked}
                  label={"提出修改 · " + row.title}
                  onClick={() => openIssue(row.key)}
                >
                  <MessageSquarePlus />
                </IconButton>
              </div>
            );
          })}
        </div>
      </section>
      <div className="review-cta">
        {done === items.length && !issue ? (
          <button disabled={locked} className="primary lab-full" onClick={onExport}>
            <ClipboardCheck size={16} />
            进行导出检查
          </button>
        ) : (
          <button className="secondary lab-full" onClick={onPreview}>
            <span className="review-go">打开预览继续试用</span>
            <span className="review-desktop">大屏试用应用</span>
            <ArrowUpRight size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
