import { useEffect, useRef, useState, useId, type ReactNode, type ButtonHTMLAttributes } from "react";
import {
  Check,
  ChevronDown,
  X,
  CircleAlert,
  LoaderCircle,
  CircleHelp,
  FolderOpen,
  Sparkles,
} from "lucide-react";
import { createPortal } from "react-dom";
import { browserDemo, demoRelay } from "../mode";

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <a className={"logo" + (small ? " compact" : "")} href="#/" aria-label="Kite 首页">
      <img src="/kite.svg" alt="" />
      <span>Kite</span>
      {browserDemo && !small && <small className="demo-tag">在线试玩</small>}
    </a>
  );
}

export function Topbar({ onHelp, onProjects }: { onHelp: () => void; onProjects: () => void }) {
  return (
    <header className="topbar">
      <Logo />
      <div className="top-actions">
        <button className="guide-link" aria-label="使用指南" onClick={onHelp}>
          <CircleHelp size={17} />
          <span>使用指南</span>
        </button>
        <button className="project-link" onClick={onProjects}>
          <FolderOpen size={17} />
          我的项目
        </button>
      </div>
    </header>
  );
}

export function IconButton({
  label,
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={"icon-btn " + className} {...props}>
      {children}
    </button>
  );
}

export function Modal({
  title,
  children,
  onClose,
  className = "",
  noHeading = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  noHeading?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const start = useRef(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const el = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    const hidden = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !e.isComposing &&
        !el.querySelector('[aria-expanded="true"][aria-haspopup="menu"]')
      ) {
        e.preventDefault();
        close.current();
      }
    };
    el.addEventListener("cancel", onCancel);
    el.addEventListener("keydown", onKeyDown);
    return () => {
      el.removeEventListener("cancel", onCancel);
      el.removeEventListener("keydown", onKeyDown);
      el.close();
      document.body.style.overflow = hidden;
      previous?.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={noHeading ? undefined : titleId}
      aria-label={noHeading ? title : undefined}
      className={"modal " + className}
      onPointerDown={(e) => {
        start.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (e.target === ref.current && start.current) onClose();
      }}
    >
      <div className="modal-inner">
        {!noHeading && (
          <header className="modal-head">
            <h2 id={titleId}>{title}</h2>
            <IconButton label="关闭" onClick={onClose}>
              <X />
            </IconButton>
          </header>
        )}
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
type Choice<T extends string> = { value: T; label: string; detail?: string; icon?: ReactNode };
export function Dropdown<T extends string>({
  value,
  options,
  onChange,
  label,
  icon,
  align = "left",
  className = "",
  up = false,
  trigger,
}: {
  value: T;
  options: Choice<T>[];
  onChange: (x: T) => void;
  label: string;
  icon?: ReactNode;
  align?: "left" | "right";
  className?: string;
  up?: boolean;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value) ?? options[0];
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        ref.current?.querySelector("button")?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const els = Array.from(
          ref.current?.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]") ?? [],
        );
        const i = els.indexOf(document.activeElement as HTMLButtonElement);
        els[(i + (e.key === "ArrowUp" ? -1 : 1) + els.length) % els.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", out);
    document.addEventListener("focusin", out);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", key);
      document.removeEventListener("focusin", out);
    };
  }, [open]);
  return (
    <div className={"drop " + className} ref={ref}>
      <button
        type="button"
        className="drop-trigger"
        onClick={() => setOpen(!open)}
        aria-label={label + "，" + current?.label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
      >
        {trigger ?? (
          <>
            {icon ?? current?.icon}
            <span>{current?.label}</span>
            <ChevronDown size={14} className="chevron" />
          </>
        )}
      </button>
      {open && (
        <div
          id={id}
          className={"drop-options " + align + (up ? " up" : "")}
          role="menu"
          aria-label={label}
        >
          <div className="menu-label">{label}</div>
          {options.map((o) => (
            <button
              key={o.value}
              role="menuitemradio"
              aria-checked={value === o.value}
              type="button"
              onClick={() => {
                onChange(o.value);
                setOpen(false);
                ref.current?.querySelector("button")?.focus();
              }}
            >
              {o.icon}
              <span>
                {o.label}
                {o.detail && <small>{o.detail}</small>}
              </span>
              {value === o.value && <Check size={16} className="selected-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export type Notice = { message: string; action?: () => void; actionText?: string; error?: boolean };
export type Notify = (message: string, options?: Omit<Notice, "message">) => void;
export function Toast({ notice, clear }: { notice: Notice | null; clear: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(clear, notice.action || notice.error ? 5800 : 3000);
    return () => clearTimeout(t);
  }, [notice, clear]);
  if (!notice) return null;
  return (
    <div role="status" className="toast">
      {notice.error ? <CircleAlert size={18} /> : <Check size={18} />}
      <span>{notice.message}</span>
      {notice.action && (
        <button
          onClick={() => {
            clear();
            notice.action?.();
          }}
        >
          {notice.actionText ?? "撤销"}
        </button>
      )}
      <IconButton label="关闭消息" onClick={clear}>
        <X size={16} />
      </IconButton>
    </div>
  );
}
export function Spinner({ size = 18 }: { size?: number }) {
  return <LoaderCircle className="spin" size={size} />;
}
export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="使用 Kite" onClose={onClose} className="guide">
      <section className="modal-body">
        <div className="guide-intro">
          <Sparkles size={19} />
          <div>
            <h3>把想法做成能用的作品</h3>
            <p>从一句话开始，Kite 会陪你完成生成、试用、修改和交付。</p>
          </div>
        </div>
        <ol className="guide-steps">
          <li>
            <div>
              <b>定下想法</b>
              <span>描述用户、目标和关键功能。可以先看一份可编辑的方案，也可以直接生成。</span>
            </div>
          </li>
          <li>
            <div>
              <b>试玩并验收</b>
              <span>在桌面或手机预览中真实操作，逐项确认表单、按钮和刷新后的数据。</span>
            </div>
          </li>
          <li>
            <div>
              <b>继续打磨</b>
              <span>用对话增加功能，或点选元素直接改文字、颜色和布局。历史版本随时可回看。</span>
            </div>
          </li>
          <li>
            <div>
              <b>备份与交付</b>
              <span>在数据面板查看本机记录，导出项目备份，完成发布前检查后再导出独立 HTML。</span>
            </div>
          </li>
        </ol>
        <details className="guide-tech">
          <summary>技术说明与隐私边界</summary>
          {demoRelay ? (
            <p>
              首页或模型菜单可启用智能模式，按需求编程、提问或审查源码。相关需求、附件、源码和必要的错误信息会经
              Railway 和演示者的 Magpie 网关传给模型服务。请只使用虚构数据。每个网络地址 24 小时内最多 8
              次模型调用，全站共享 30 次，规划、编程与自动修复分别计数。刷新后需要重新启用。
            </p>
          ) : browserDemo ? (
            <p>
              在线试玩使用端侧模式。可以生成常用应用、修改源码、制作 3D 模型和导出作品。自由编程、问应用和
              AI 审查需要安装完整版并连接模型服务。
            </p>
          ) : (
            <p>
              智能模式使用本机配置的模型服务生成 HTML、CSS 和
              JavaScript。需求、附件内容和修改时的源码会发给所选服务，请勿输入敏感信息。
            </p>
          )}
          <p>
            端侧模式在浏览器内运行 BGE
            语义模型并组合常用功能，适合清单、记账、打卡等场景，不向外部服务发送内容。首次运行会加载约 14
            MB 的模型。
          </p>
          <p>
            {browserDemo
              ? "项目和记录只保存在当前浏览器。清除站点数据或关闭无痕窗口会丢失记录，请从「我的项目」导出备份后再换设备。"
              : "项目与应用数据保存在这台电脑的 SQLite 数据库。"}
            导出的 HTML 不包含预览中录入的数据，独立 HTML 运行在工作台沙盒之外，请先完成检查。
          </p>
        </details>
        <div className="keys">
          <kbd>Enter</kbd> 发送 <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行
        </div>
      </section>
    </Modal>
  );
}
