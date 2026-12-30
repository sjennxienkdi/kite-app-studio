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

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <a className={"logo" + (small ? " compact" : "")} href="#/" aria-label="Kite 首页">
      <img src="/kite.svg" alt="" />
      <span>Kite</span>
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
    el.addEventListener("cancel", onCancel);
    return () => {
      el.removeEventListener("cancel", onCancel);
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
        <h3>
          <Sparkles size={18} />
          从一句话开始
        </h3>
        <p>
          描述谁要用、要做什么、什么样的界面。比如“做一个阅读清单，可以按在读和已读筛选，支持星级评分，使用墨绿色”。也可以上传
          CSV 表格，或从灵感广场选择应用。
        </p>
        <h3>选择生成方式</h3>
        <p>
          智能模式会让模型判断是否能直接组合常用功能。遇到定制交互时，它会转为编写完整代码。指定某个大模型可直接编程。
        </p>
        <p>
          大模型通过本机配置的服务生成 HTML、CSS 和
          JavaScript。需求、附件内容和修改时的应用源码会发给所选服务，请勿输入敏感信息。
        </p>
        <p>
          端侧模式在浏览器内运行 BGE
          语义模型并组合内置功能，适合清单、记账、打卡等常见应用，不向外部服务发送内容。首次运行从本机加载约
          14 MB。
        </p>
        <h3>预览、继续修改与恢复</h3>
        <p>
          成功生成后可切换手机预览，在对话中继续调整，或直接编辑源码。使用内置功能生成的应用还能点「调整外观」修改配色和布局。保存源码后会转为自定义代码模式，后续通过大模型或手动编辑修改。每次成功修改都会生成新版本，历史版本可恢复。
        </p>
        <h3>保存在这台电脑上</h3>
        <p>
          项目和应用数据自动保存到本机数据库。导出的 HTML
          可独立运行，不包含预览中录入的数据。导入的表格会成为应用的初始内容。独立 HTML
          在工作台沙盒外运行，请先检查代码。
        </p>
        <p>
          在「我的项目」中点击下载图标可备份一个项目的需求、所有版本和已保存的数据。点击「导入备份」会创建独立副本。
        </p>
        <div className="keys">
          <kbd>Enter</kbd> 发送 <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行
        </div>
      </section>
    </Modal>
  );
}
