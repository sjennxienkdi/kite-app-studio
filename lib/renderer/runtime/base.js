// Small DOM toolkit. Form values and user-entered strings never become raw HTML.
const $ = (selector, node = document) => node.querySelector(selector);
const $$ = (selector, node = document) => Array.from(node.querySelectorAll(selector));
const root = $("#root");
const currentDate = () => new Date();
const dateId = (d) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
function day(offset = 0, base = currentDate()) {
  const d = new Date(base);
  d.setDate(d.getDate() + offset);
  return dateId(d);
}
const uid = () => crypto.randomUUID?.() || Math.random().toString(36).slice(2);
const money = (n) =>
  Number(n || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "class") node.className = value || "";
    else if (key === "style") Object.assign(node.style, value);
    else if (value !== false && value != null)
      node.setAttribute(key, value === true ? "" : String(value));
  }
  node.append(...children.flat(Infinity).filter((x) => x !== false && x != null));
  return node;
}
const box = (cl, ...kids) => el("div", { class: cl }, ...kids);
const txt = (v, cl = "") => el("span", { class: cl }, v);
const btn = (label, fn, cl = "", attrs = {}) =>
  el("button", { type: "button", class: cl, onclick: fn, ...attrs }, label);
const svgPaths = {
  plus: "M12 5v14M5 12h14",
  check: "m5 12 5 5L20 7",
  close: "m6 6 12 12M6 18 18 6",
  download: "M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5",
  trash: "M4 6h16M10 10v7m4-7v7M6 6l1 15h10l1-15M9 6V3h6v3",
  edit: "M15 5l4 4M4 20l4-1L21 6l-3-3L5 16Z",
  star: "m12 3 3 6 6.5 1-4.75 4.6 1.15 6.4-5.9-3.2L6.1 21l1.15-6.4L2.5 10 9 9Z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  left: "m14 6-6 6 6 6",
  right: "m10 6 6 6-6 6",
  more: "M5 12h.2M12 12h.2M19 12h.2",
  reset: "M4 11a8 8 0 1 1 1.8 6M4 4v7h6",
  play: "M7 4v16l13-8Z",
  pause: "M8 5v14m8-14v14",
  sound: "M4 9v6h4l5 4V5L8 9Zm13 0a5 5 0 0 1 0 6m2-9a9 9 0 0 1 0 12",
  bag: "M5 7h14l1 14H4ZM9 9V6a3 3 0 0 1 6 0v3",
  list: "M9 6h12M9 12h12M9 18h12M4 6h.1M4 12h.1M4 18h.1",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  leaf: "M20 4C8 4 3 8 5 15q2 6 10 3c5-2 5-8 5-14ZM3 21l12-11",
  spark: "M12 2q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10Z",
  palette: "M4 19l2-5 11-11 4 4-11 11Zm11-14 4 4M3 21h18",
  calendar: "M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16M8 14h.1m4 0h.1m4 0h.1",
  coin: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 8l4 4 4-4M12 12v5M9 13h6M9 16h6",
};
function icon(name, size = 17) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  for (const [k, v] of Object.entries({
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.9,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    svg.setAttribute(k, v);
  path.setAttribute("d", svgPaths[name] || svgPaths.spark);
  svg.append(path);
  return svg;
}
function tool(name, label, fn, active = false) {
  return btn(icon(name), fn, "tool" + (active ? " active" : ""), { "aria-label": label, title: label });
}
function select(options, value, label, onChange, attrs = {}) {
  const node = el("select", { "aria-label": label, onchange: (e) => onChange(e.target.value), ...attrs });
  for (const opt of options) {
    const [id, text] = Array.isArray(opt) ? opt : [opt, opt];
    node.append(el("option", { value: id, selected: id === value }, text));
  }
  return node;
}
let toastTimeout;
function toast(text, undo) {
  const bar = $("#message");
  bar.replaceChildren(txt(text));
  if (undo)
    bar.append(
      btn(
        "撤销",
        () => {
          bar.hidden = true;
          undo();
        },
        "text-btn",
      ),
    );
  bar.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => (bar.hidden = true), undo ? 5500 : 2500);
}
function dialog(title, content) {
  const dialog = el("dialog", { "aria-label": title });
  function close() {
    dialog.close();
    dialog.remove();
  }
  dialog.addEventListener("cancel", close);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close();
  });
  dialog.append(
    box("sheet", box("spread", el("h2", {}, title), tool("close", "关闭", close)), content(close)),
  );
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector("[data-first-field]")?.focus({ preventScroll: true });
  return dialog;
}
function get(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem("kite:" + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function put(key, value) {
  try {
    localStorage.setItem("kite:" + key, JSON.stringify(value));
    return true;
  } catch {
    toast("空间不足，请导出或清理部分数据");
    return false;
  }
}
function saveFile(content, type, name) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = el("a", { download: name, href: url });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function seed(s) {
  return s.rows.map((row, i) => {
    const data = {
      id: uid(),
      done: !s.initialData && s.kind === "tasks" && s.view !== "board" && i === 3,
      star: false,
      example: !s.initialData,
    };
    for (const f of s.fields) {
      const value = row[f.key] ?? f.options?.[0] ?? "";
      data[f.key] =
        !s.initialData && f.type === "date" && /^@-?\d+$/.test(value)
          ? day(Number(value.slice(1)))
          : value;
    }
    if (s.kind === "tasks" && s.view === "board")
      data.done = data.stage === s.fields.find((f) => f.key === "stage")?.options?.at(-1);
    if (s.kind === "habit" && !s.initialData)
      data.checks = Array.from({ length: 9 }, (_, k) => -k)
        .filter((k) => (k ? (k - i) % 4 !== 0 : i < 2))
        .map((k) => day(k));
    return data;
  });
}

function fieldInput(f, current = "") {
  const common = { name: f.key, "aria-label": f.label, required: !!f.required, autocomplete: "off" };
  if (f.type === "select")
    return select(
      f.options.includes(current) || !current ? f.options : [current, ...f.options],
      current,
      f.label,
      () => {},
      common,
    );
  if (f.type === "textarea")
    return el(
      "textarea",
      { ...common, maxlength: 3000, rows: 3, placeholder: "填写" + f.label },
      current,
    );
  return el("input", {
    ...common,
    type: f.type,
    value: current,
    placeholder: f.type === "url" ? "https://…" : "填写" + f.label,
    maxlength: 240,
    step: ["number", "time"].includes(f.type) ? "any" : null,
    min: ["amount", "price", "qty", "threshold"].includes(f.key) ? 0 : null,
    required: f.required || f.key === "amount" || f.key === "price",
  });
}

function editor(s, row, commit, remove, defaults = {}) {
  dialog((row ? "编辑" : "添加") + s.item, (close) => {
    const form = el("form", {
      class: "editor",
      onsubmit: (e) => {
        e.preventDefault();
        const data = new FormData(e.target),
          next = { ...row, id: row?.id ?? uid() };
        for (const f of s.fields) next[f.key] = String(data.get(f.key) ?? "").trim();
        if (!next.title) {
          toast("请填写" + s.fields[0].label);
          return;
        }
        if (next.url && !/^https?:\/\//i.test(next.url)) {
          toast("请使用 HTTP 或 HTTPS 网址");
          return;
        }
        close();
        commit(next);
      },
    });
    for (const f of s.fields) {
      const current = row?.[f.key] ?? defaults[f.key] ?? (f.type === "date" ? day() : "");
      const control = fieldInput(f, current);
      if (f.key === "title") {
        control.setAttribute("data-first-field", "");
        control.pattern = ".*\\S.*";
      }
      form.append(
        el(
          "label",
          { class: f.type === "textarea" || f.key === "title" ? "wide" : "" },
          f.label,
          control,
        ),
      );
    }
    form.append(
      box(
        "row wide end",
        row && remove
          ? btn(
              [icon("trash"), "删除"],
              () => {
                close();
                remove();
              },
              "danger push",
            )
          : null,
        btn("取消", close),
        el("button", { type: "submit", class: "primary" }, row ? "保存修改" : "确认添加"),
      ),
    );
    return form;
  });
}

let current = APP.sections.find((s) => s.id === get("tab", null)) || APP.sections[0];
let stopPage;
function render() {
  stopPage?.();
  const s = current;
  document.body.dataset.page = s.kind;
  document.documentElement.dataset.style = APP.look;
  root.replaceChildren();
  if (APP.sections.length > 1) {
    const nav = el("nav", { "aria-label": "应用页面" });
    for (const section of APP.sections)
      nav.append(
        btn(
          section.title,
          () => {
            current = section;
            put("tab", section.id);
            render();
          },
          section === s ? "active" : "",
          { "aria-pressed": String(section === s) },
        ),
      );
    root.append(nav);
  }
  const main = el("main", { class: "page " + s.kind });
  root.append(main);
  const init = pages[s.kind] ?? pages.records;
  stopPage = init(s, main);
}
