// Loaded into a disposable preview exclusively for visual editing. This code
// is never included in the generated HTML. All data crossing back is untrusted.
(function (token) {
  "use strict";
  const send = (type, payload = {}) => parent.postMessage({ kite: token, type, ...payload }, "*");
  let picking = true;
  let active = "",
    hovered = null,
    overlay,
    tag,
    edits,
    guide,
    scheduled = false;
  function hex(input) {
    const values = input.match(/[\d.]+/g);
    if (!values || values.length < 3 || (values.length > 3 && Number(values[3]) === 0)) return null;
    return (
      "#" +
      values
        .slice(0, 3)
        .map((x) =>
          Math.max(0, Math.min(255, Math.round(Number(x))))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  }
  const valid = (str) => /^[A-Za-z_][\w-]{0,48}$/.test(str);
  function identify(target) {
    const exact = [],
      common = [];
    let node = target;
    while (node && node !== document.body && exact.length < 16) {
      let name = node.localName;
      if (!/^[a-z][a-z0-9-]{0,38}$/.test(name)) return;
      const classes = Array.from(node.classList)
        .filter(
          (s) =>
            valid(s) &&
            ![
              "active",
              "selected",
              "hover",
              "dragging",
              "open",
              "disabled",
              "current",
              "done",
              "checked",
              "pressed",
            ].includes(s),
        )
        .slice(0, 2);
      const usefulId = valid(node.id) && !/\d{4}/.test(node.id);
      name += usefulId ? "#" + node.id : classes.map((s) => "." + s).join("");
      const siblings = Array.from(node.parentElement?.children || []).filter(
        (el) => el.localName === node.localName,
      );
      const duplicate = siblings.some((n) => n !== node && n.matches(name));
      common.unshift(name);
      exact.unshift(name + (duplicate ? ":nth-of-type(" + (siblings.indexOf(node) + 1) + ")" : ""));
      node = node.parentElement;
    }
    if (node !== document.body || !exact.length) return;
    const path = "body>" + exact.join(">");
    const group = "body>" + common.join(">");
    if (path.length > 640 || group.length > 640 || document.querySelector(path) !== target) return;
    const matches = document.querySelectorAll(group).length;
    if (!matches) return;
    const css = getComputedStyle(target);
    const label = target.matches("input,select,textarea")
      ? target.localName
      : (target.getAttribute("aria-label") || target.textContent || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 60);
    const literal =
      !target.childElementCount && !target.matches("input,textarea,select,option,[contenteditable]")
        ? (originals.get(target) ?? target.textContent ?? "").trim()
        : "";
    return {
      path,
      literal: literal && literal.length <= 200 ? literal : undefined,
      group,
      matches,
      label,
      tag: target.localName,
      color: hex(css.color) || "#000000",
      backgroundColor: hex(css.backgroundColor),
      fontSize: Math.round(parseFloat(css.fontSize) || 16),
      fontWeight: Math.round(parseFloat(css.fontWeight) || 400),
      borderRadius: Math.round(parseFloat(css.borderTopLeftRadius) || 0),
      textAlign: css.textAlign,
    };
  }
  function paint() {
    scheduled = false;
    if (!overlay) return;
    let target;
    try {
      target =
        picking && (hovered?.isConnected ? hovered : active ? document.querySelector(active) : null);
    } catch {}
    if (!target) {
      overlay.style.display = "none";
      return;
    }
    const rect = target.getBoundingClientRect();
    overlay.style.cssText =
      "position:fixed!important;display:block!important;pointer-events:none!important;box-sizing:border-box!important;border:2px solid #367aff!important;background:#367aff0e!important;z-index:2147483647!important;left:" +
      rect.left +
      "px!important;top:" +
      rect.top +
      "px!important;width:" +
      rect.width +
      "px!important;height:" +
      rect.height +
      "px!important;border-radius:3px!important;";
    tag.style.cssText =
      "position:absolute!important;left:" +
      Math.max(-rect.left, 0) +
      "px!important;" +
      (rect.top < 25 ? "top:0;" : "bottom:100%;") +
      "background:#2263ed!important;color:white!important;padding:3px 6px!important;white-space:nowrap!important;border-radius:4px!important;pointer-events:none!important;font:12px/1.3 system-ui!important;letter-spacing:0!important;";
    tag.textContent = target.localName + " · " + Math.round(rect.width) + " × " + Math.round(rect.height);
  }
  function raf() {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(paint);
    }
  }
  function element(e) {
    if (!(e.target instanceof Element)) return;
    const node =
      e.target.closest("button, a, [role=button], label") ||
      e.target.closest("svg")?.parentElement ||
      e.target;
    if (
      !(node instanceof HTMLElement) ||
      node === document.body ||
      node === document.documentElement ||
      node === overlay ||
      overlay?.contains(node)
    )
      return;
    return node;
  }
  function choose(e) {
    if (!picking) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== "click") return;
    const target = element(e);
    if (!target) return;
    const data = identify(target);
    if (!data) {
      send("pick");
      return;
    }
    hovered = null;
    active = data.path;
    raf();
    send("pick", { picked: data });
  }
  const originals = new Map();
  window.addEventListener("message", (e) => {
    if (e.source !== parent || e.data?.kite !== token || e.data.type !== "visual" || !edits) return;
    const { mode, path, css, copy } = e.data;
    picking = mode === "pick";
    if (typeof css === "string") edits.textContent = css;
    for (const [node, text] of originals)
      if (node.isConnected && !node.childElementCount) node.textContent = text;
    originals.clear();
    for (const edit of copy ?? []) {
      const node = document.querySelector(edit.path);
      if (node && !node.childElementCount && node.textContent.trim() === edit.before) {
        originals.set(node, node.textContent);
        node.textContent = edit.after;
      }
    }
    guide.textContent = picking ? "body,body *{cursor:crosshair!important}" : "";
    active = typeof path === "string" ? path : "";
    hovered = null;
    raf();
  });
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!picking || e.pointerType === "touch") return;
      const target = element(e);
      if (hovered !== target) {
        hovered = target;
        raf();
      }
    },
    true,
  );
  document.addEventListener("pointerleave", () => {
    hovered = null;
    raf();
  });
  for (const type of [
    "pointerdown",
    "pointerup",
    "click",
    "dblclick",
    "mousedown",
    "mouseup",
    "submit",
    "contextmenu",
    "dragstart",
  ])
    window.addEventListener(type, choose, true);
  window.addEventListener(
    "keydown",
    (e) => {
      if (!picking) return;
      if (e.key === "Escape") send("unpick");
      if (e.key === "Enter" || e.key === " ") choose(e);
    },
    true,
  );
  window.addEventListener("resize", raf);
  window.addEventListener("scroll", raf, true);
  window.addEventListener("DOMContentLoaded", () => {
    edits = document.createElement("style");
    guide = document.createElement("style");
    document.head.append(edits, guide);
    overlay = document.createElement("div");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.display = "none";
    tag = document.createElement("span");
    overlay.append(tag);
    document.documentElement.append(overlay);
    guide.textContent = "body,body *{cursor:crosshair!important}";
  });
})(__TOKEN__);
