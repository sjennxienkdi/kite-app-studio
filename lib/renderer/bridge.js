// Runs only inside a sandboxed, opaque-origin frame. The parent owns SQLite.
(function (token, seed, checkOnly) {
  "use strict";
  const send = (type, payload = {}) => parent.postMessage({ kite: token, type, ...payload }, "*");
  // Never walk arbitrary objects (getters, cyclic data and form values). Only
  // report the first string/error and stack coordinates from this document.
  const lineOffset = document.currentScript?.textContent.split("\n").length || 0;
  const lineNumber = (n) => Math.max(1, Number(n) - lineOffset);
  const seen = new Set();
  function report(kind, value, error, line) {
    try {
      if (seen.size >= 50) return;
      const text = typeof value === "string" ? value : value instanceof Error ? value.message : "";
      const message = (
        text?.trim() || (kind === "console" ? "应用调用了 console.error" : "未捕获的异常")
      ).slice(0, 440);
      const trace = typeof error?.stack === "string" ? error.stack.slice(0, 4000) : "";
      const stack =
        trace
          .split("\n")
          .flatMap((row) => {
            const match = row.match(/about:srcdoc:(\d+):(\d+)/);
            if (!match || +match[1] <= lineOffset) return [];
            const name = row.match(/\bat ([\w.$<> ]{1,70}) \(/)?.[1];
            return [(name ? name + " · " : "") + "index.html:" + lineNumber(match[1]) + ":" + match[2]];
          })
          .slice(0, 6)
          .join("\n") || (line > lineOffset ? "index.html:" + lineNumber(line) : "");
      const identity = kind + message + stack;
      if (seen.has(identity)) return;
      seen.add(identity);
      send(kind === "console" ? "console" : "problem", { kind, message, stack });
    } catch {
      /* A failed diagnostic must never break the application. */
    }
  }
  const originalConsoleError = console.error.bind(console);
  console.error = (...args) => {
    report("console", args[0], args[0] instanceof Error ? args[0] : new Error());
    originalConsoleError(...args);
  };
  window.addEventListener("error", (e) => report("error", e.message, e.error, e.lineno));
  window.addEventListener("unhandledrejection", (e) => report("promise", e.reason, e.reason));
  function makeStorage(init, persist) {
    const data = new Map(Object.entries(init));
    let size = JSON.stringify(init).length;
    const entrySize = (key, value) => JSON.stringify(key).length + JSON.stringify(value).length + 1;
    const blocked = ["__proto__", "prototype", "constructor"];
    const api = {
      get length() {
        return data.size;
      },
      key(index) {
        return Array.from(data.keys())[index] ?? null;
      },
      getItem(key) {
        return data.get(String(key)) ?? null;
      },
      setItem(key, v) {
        key = String(key);
        v = String(v);
        if (data.get(key) === v) return;
        const previous = data.has(key) ? entrySize(key, data.get(key)) : 0;
        const comma = !data.has(key) && data.size > 0 ? 1 : 0;
        const projected = size + entrySize(key, v) - previous + comma;
        if (
          blocked.includes(key) ||
          key.length > 300 ||
          (!data.has(key) && data.size >= 300) ||
          projected > 2000000
        ) {
          if (persist && !checkOnly) send("quota");
          throw new DOMException("Storage capacity exceeded", "QuotaExceededError");
        }
        size = projected;
        data.set(key, v);
        if (persist && !checkOnly) send("write", { key, value: v });
      },
      removeItem(key) {
        key = String(key);
        if (!data.has(key)) return;
        size -= entrySize(key, data.get(key)) + (data.size === 1 ? 0 : 1);
        data.delete(key);
        if (persist && !checkOnly) send("write", { key, value: null });
      },
      clear() {
        data.clear();
        size = 2;
        if (persist && !checkOnly) send("clear");
      },
    };
    return new Proxy(api, {
      get(obj, key) {
        return key in obj ? Reflect.get(obj, key) : data.get(String(key));
      },
      set(obj, key, value) {
        obj.setItem(key, value);
        return true;
      },
      deleteProperty(obj, key) {
        obj.removeItem(key);
        return true;
      },
      ownKeys() {
        return Array.from(data.keys());
      },
      getOwnPropertyDescriptor(obj, key) {
        if (data.has(key))
          return { value: data.get(key), configurable: true, writable: true, enumerable: true };
        return Object.getOwnPropertyDescriptor(obj, key);
      },
    });
  }
  Object.defineProperty(window, "localStorage", { value: makeStorage(seed, true) });
  Object.defineProperty(window, "sessionStorage", { value: makeStorage({}, false) });
  // Opaque-origin blob downloads behave inconsistently across browsers. Pass
  // only the clicked file to the host and keep direct navigation disallowed.
  const blobs = new Map();
  const createURL = URL.createObjectURL.bind(URL);
  const revokeURL = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    const url = createURL(blob);
    if (blob instanceof Blob && blob.size <= 8 * 1024 * 1024) blobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    blobs.delete(url);
    revokeURL(url);
  };
  function dataFile(url) {
    if (!url.startsWith("data:") || url.length > 12000000) return;
    const comma = url.indexOf(",");
    if (comma === -1) return;
    const head = url.slice(5, comma),
      body = url.slice(comma + 1);
    try {
      const data = head.endsWith(";base64")
        ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
        : decodeURIComponent(body);
      return new Blob([data], { type: head.split(";")[0] });
    } catch {
      return;
    }
  }
  let clickedAt = -Infinity;
  for (const event of ["pointerdown", "keydown", "click"]) {
    window.addEventListener(
      event,
      (e) => {
        if (e.isTrusted) clickedAt = performance.now();
      },
      true,
    );
  }
  function handleLink(anchor) {
    const href = anchor.getAttribute("href") || "";
    if (checkOnly) return;
    if (!anchor.hasAttribute("download") || !/^(blob:|data:)/i.test(href)) {
      send("link");
      return;
    }
    const file = blobs.get(href) || dataFile(href);
    if (!file || file.size > 8 * 1024 * 1024) {
      send("file-error");
      return;
    }
    // Browsers can drop transient activation between iframe and top-level
    // window. In that case the host offers a separate, explicit save button.
    const activated = performance.now() - clickedAt < 2800;
    clickedAt = -Infinity;
    send("file", { file, filename: anchor.download, activated });
  }
  // A click on a detached download anchor never bubbles to document.
  const nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.isConnected && this.hasAttribute("download") && this.hasAttribute("href"))
      return handleLink(this);
    return nativeClick.call(this);
  };
  document.addEventListener(
    "click",
    (e) => {
      const anchor = e.target.closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (href.startsWith("#")) return;
      e.preventDefault();
      handleLink(anchor);
    },
    true,
  );
  window.addEventListener("submit", (e) => e.preventDefault());
  // Only send counts. Labels and input contents can contain private application data.
  // No synthetic clicks: a control may remove records, start a download or bill a user.
  function inspectUI() {
    try {
      return countControls();
    } catch {
      return undefined;
    }
  }
  function countControls() {
    const visible = (el) =>
      el.getClientRects().length &&
      getComputedStyle(el).visibility !== "hidden" &&
      !el.closest("[hidden],[inert]");
    const buttons = Array.from(
      document.querySelectorAll(
        "button,[role=button],input[type=submit],input[type=button],input[type=image]",
      ),
    )
      .slice(0, 1000)
      .filter(visible);
    const fields = Array.from(
      document.querySelectorAll(
        "input:not([type=hidden],[type=button],[type=submit],[type=reset],[type=search],[type=image],[readonly]),textarea:not([readonly]),select",
      ),
    )
      .slice(0, 500)
      .filter(visible);
    const areas = new Set(
      fields.map((e) => e.closest("form,[role=form],dialog,[role=dialog]") || document.body),
    );
    let forms = 0,
      missingSubmit = 0;
    for (const area of areas) {
      if (forms === 40) break;
      const inputs = fields.filter((e) => area.contains(e));
      if (
        area.matches("[role=search]") ||
        !inputs.some((e) =>
          e.matches(
            "input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=date],[type=time],[type=file]),textarea",
          ),
        )
      )
        continue;
      if (!area.matches("form,[role=form]") && inputs.length < 2) continue;
      if (
        area === document.body &&
        !inputs.some((e) => e.required || e.getAttribute("aria-required") === "true") &&
        inputs.length < 3
      )
        continue;
      forms++;
      const acts = buttons.filter((b) => area.contains(b) || b.form === area);
      const submit = acts.some(
        (b) =>
          (b.form === area && /^(submit|image)$/.test(b.type)) ||
          /保存|提交|创建|完成|确定|确认|下一步|发送|应用|登记|记一笔|下单|登录|注册|更新|加入|发布|新建|^(?:添加|新增|添加记录|新增记录|\+|✓)$|\b(?:save|submit|create|confirm|update|finish|send|done|continue|apply|register|sign in|log in|next|add)\b/i.test(
            (b.getAttribute("aria-label") || b.getAttribute("title") || b.value || b.textContent || "")
              .trim()
              .slice(0, 80),
          ),
      );
      if (!submit && !(area.onsubmit && !acts.length)) missingSubmit++;
    }
    return { forms, missingSubmit, controls: buttons.length };
  }
  window.addEventListener("DOMContentLoaded", () => {
    let retries = 0;
    setTimeout(
      function announce() {
        const rendered = Boolean(
          document.body &&
          (document.body.innerText.trim() ||
            document.body.querySelector("canvas,svg,input,button,img,textarea,[contenteditable]")),
        );
        const root = document.documentElement;
        // The root scroll area can exclude a gutter or round down a pixel at
        // fractional browser zoom. That is not evidence of missing content.
        const viewport = root.clientWidth || window.innerWidth;
        if ((!rendered || !viewport) && retries++ < 3) {
          setTimeout(announce, 80 * retries);
          return;
        }
        let audit = inspectUI();
        send("ready", {
          audit,
          rendered,
          viewport,
          contentWidth: Math.max(viewport, root.scrollWidth),
          brokenImages: Array.from(document.images).filter(
            (img) => img.currentSrc && img.complete && !img.naturalWidth,
          ).length,
        });
        if (!checkOnly && typeof MutationObserver !== "undefined") {
          let timer;
          const schedule = () => {
            if (timer) return;
            timer = setTimeout(() => {
              timer = undefined;
              const current = inspectUI();
              if (
                current?.forms !== audit?.forms ||
                current?.controls !== audit?.controls ||
                current?.missingSubmit !== audit?.missingSubmit
              ) {
                audit = current;
                send("audit", { audit });
              }
            }, 300);
          };
          new MutationObserver(schedule).observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["hidden", "open", "aria-hidden", "style", "class"],
          });
          window.addEventListener("resize", schedule);
        }
      },
      checkOnly ? 140 : 0,
    );
  });
})(__TOKEN__, __SEED__, __CHECK__);
