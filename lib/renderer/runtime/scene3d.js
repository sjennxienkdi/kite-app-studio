// Keep the authored design separate from the user's saved objects. Changes
// are reconciled in this iframe, never by sending the saved scene to a model.
pages.scene3d = function scene3d(s, main) {
  const key = "scene3d:" + s.id,
    kit = makeMeshKit(),
    limit = 64;
  const types = {
    cube: "立方体",
    sphere: "球体",
    cylinder: "圆柱体",
    cone: "圆锥体",
    frustum: "圆台",
    torus: "圆环",
    prism: "三棱柱",
    keycap: "键帽",
  };
  const colors = ["#e07a40", "#eecc79", "#078679", "#4b80ed", "#9b7bd9", "#e9edf4", "#252e3d"];
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const defaults = () =>
    base.objects.some((p) => p.type === "keycap")
      ? { yaw: 13, pitch: 51, zoom: 1 }
      : { yaw: 24, pitch: 16, zoom: 1 };
  const clamp = (v, min, max, fallback = 0) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const base = s.scene || {
    objects: s.rows.map((r, i) => ({
      name: r.title || "模型",
      type: ["cube", "sphere", "cylinder"][i % 3],
      id: ["block", "ball", "base"][i] || "item" + i,
      position: [(i - 1) * 1.65, 0.7, 0],
      rotation: [0, 0, 0],
      size: [1.32, 1.32, 1.32],
      color: colors[(i + 3) % 6],
      finish: "matte",
    })),
    joints: [],
  };
  function legacy(raw) {
    const val = clone(raw);
    val.camera = { yaw: val.rotation?.y ?? 24, pitch: -(val.rotation?.x ?? -16), zoom: val.zoom ?? 1 };
    val.objects = val.objects.map((o, i) => ({
      id: base.objects[i]?.id ?? "u" + uid(),
      name: o.name,
      type: o.type,
      color: o.color,
      finish: "matte",
      position: [o.x / 100, 0.66 - o.y / 100, o.z / 100],
      size: Array(3).fill(o.size / 100),
      rotation: [0, 0, 0],
    }));
    return val;
  }
  const validVec = (v, a, b) =>
    Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && n >= a && n <= b);
  const validId = (id) =>
    typeof id === "string" && /^[a-zA-Z][\w-]{0,39}$/.test(id) && !Object.hasOwn(Object.prototype, id);
  const validName = (name) => typeof name === "string" && name.trim() && name.length <= 42;
  const linear = (type) => ["keycap", "prism", "cube"].includes(type);
  const entities = (items) => items.reduce((n, p) => n + (p.repeat?.count ?? 1), 0);
  function objects(value) {
    if (
      !Array.isArray(value) ||
      value.length > limit ||
      new Set(value.map((p) => p?.id)).size !== value.length
    )
      throw Error("对象过多或编号重复");
    const parts = value.map((p) => {
      if (
        !p ||
        !validId(p.id) ||
        !validName(p.name) ||
        !Object.hasOwn(types, p.type) ||
        !/^#[\da-f]{6}$/i.test(p.color) ||
        !validVec(p.position, -500, 500) ||
        !validVec(p.rotation, -360, 360) ||
        !validVec(p.size, 0.01, 400) ||
        !["matte", "metal", "light"].includes(p.finish)
      )
        throw Error("部件参数不合法");
      const { id, name, type, color, position, rotation, size, finish } = p;
      const part = {
        id,
        name,
        type,
        color,
        position: [...position],
        rotation: [...rotation],
        size: [...size],
        finish,
        ...(p.ratio !== undefined ? { ratio: clamp(p.ratio, 0.05, 1, 0.45) } : {}),
      };
      if (p.repeat !== undefined) {
        const { count, step } = p.repeat;
        if (
          !linear(type) ||
          !Number.isInteger(count) ||
          count < 2 ||
          count > 24 ||
          !validVec(step, -100, 100) ||
          step.every((n) => n === 0)
        )
          throw Error("部件阵列参数不合法");
        part.repeat = { count, step: [...step] };
      }
      if (p.legends !== undefined) {
        if (
          type !== "keycap" ||
          !Array.isArray(p.legends) ||
          p.legends.length > (part.repeat?.count ?? 1) ||
          p.legends.some((v) => typeof v !== "string" || v.length > 8 || /[\u0000-\u001f]/.test(v))
        )
          throw Error("键帽文字与阵列不匹配。");
        part.legends = [...p.legends];
      }
      return part;
    });
    if (entities(parts) > 192) throw Error("展开后最多支持 192 个实体。");
    return parts;
  }
  function joints(items) {
    if (!Array.isArray(items) || items.length > 5) throw Error("关节数量不合法");
    return items.map((j) => {
      if (
        !j ||
        !validName(j.name) ||
        !["x", "y", "z"].includes(j.axis) ||
        !validVec(j.pivot, -500, 500) ||
        !Number.isFinite(j.min) ||
        !Number.isFinite(j.max) ||
        j.min > 0 ||
        j.max < 0 ||
        j.min >= j.max ||
        !Array.isArray(j.parts) ||
        j.parts.length > limit ||
        !j.parts.every(validId)
      )
        throw Error("关节定义有误");
      return {
        name: j.name,
        axis: j.axis,
        ...(j.driver === "brightness" ? { driver: j.driver } : {}),
        pivot: [...j.pivot],
        min: Math.max(-180, j.min),
        max: Math.min(180, j.max),
        parts: [...j.parts],
      };
    });
  }
  function restore(raw, strict = false) {
    const camera = raw.camera || defaults(),
      parts = objects(raw.objects);
    const known = new Set(parts.map((p) => p.id));
    const links = joints(raw.joints || [])
      .map((j) => {
        if (
          strict &&
          (!j.parts.length ||
            j.parts.some((id) => !known.has(id)) ||
            new Set(j.parts).size !== j.parts.length)
        )
          throw Error("关节引用了重复或不存在的部件。");
        return { ...j, parts: j.parts.filter((id) => known.has(id)) };
      })
      .filter((j) => j.parts.length);
    if (new Set(links.map((j) => j.name)).size !== links.length) throw Error("关节名称重复。");
    const angles = Object.fromEntries(
      links.map((j) => [j.name, clamp(raw.angles?.[j.name], j.min, j.max)]),
    );
    return {
      objects: parts,
      joints: links,
      angles,
      brightness: clamp(raw.brightness, 25, 160, 100),
      effect: ["pulse", "spectrum"].includes(raw.effect) ? raw.effect : "steady",
      camera: {
        yaw: clamp(camera.yaw, -360, 360, 24),
        pitch: clamp(camera.pitch, -89.99, 89.99, 16),
        zoom: clamp(camera.zoom, 0.35, 4, 1),
      },
      light: raw.light !== false,
      grid: raw.grid !== false,
      wire: !!raw.wire,
      auto: !!raw.auto,
    };
  }
  function reconcile(old, now) {
    const prior = objects(old.objects);
    const active = new Map(now.objects.map((p) => [p.id, p]));
    const merged = [];
    for (const next of base.objects) {
      const was = prior.find((p) => p.id === next.id),
        current = active.get(next.id);
      if (!was) merged.push(clone(next));
      else if (current) {
        const result = clone(next);
        for (const k of ["name", "type", "finish", "color", "ratio", "size", "position", "rotation"]) {
          if (Array.isArray(next[k]))
            result[k] = next[k].map((v, i) => (v === was[k][i] ? current[k][i] : v));
          else if (was[k] === next[k]) result[k] = current[k];
        }
        if (eq(was.repeat, next.repeat)) result.repeat = current.repeat;
        if (eq(was.legends, next.legends)) result.legends = current.legends;
        if (!linear(result.type)) delete result.repeat;
        if (result.type !== "keycap") delete result.legends;
        else if (result.legends) result.legends = result.legends.slice(0, result.repeat?.count ?? 1);
        merged.push(result);
      }
    }
    for (const p of now.objects)
      if (!prior.some((o) => o.id === p.id) && !merged.some((o) => o.id === p.id)) merged.push(p);
    if (merged.length > limit) throw Error("合并超出 64 个部件");
    // New authored settings take effect on explicit version restores. Unrelated
    // AI edits keep the camera and the user's current joint adjustments.
    const nextPose = {};
    if (base.pose && !eq(old.pose, base.pose)) {
      const previousPose = restore({ ...old, ...old.pose });
      for (const [k, v] of Object.entries(base.pose)) {
        if (k === "angles" || k === "camera") {
          nextPose[k] = { ...now[k] };
          for (const [name, value] of Object.entries(v))
            if (previousPose[k][name] !== value) nextPose[k][name] = value;
        } else if (!eq(previousPose[k], v)) nextPose[k] = v;
      }
    }
    return restore({ ...now, ...nextPose, objects: merged, joints: base.joints });
  }
  const initial = () => restore({ ...base, ...(base.pose || {}) });
  const saved = get(key, null);
  let state = initial(),
    bookmarks = {},
    bookmarkNames = {},
    damaged = false;
  if (saved)
    try {
      state = restore(saved.camera ? saved : legacy(saved));
      if (saved.source && !eq(saved.source, base)) state = reconcile(saved.source, state);
      for (const tag of ["A", "B"])
        if (saved.bookmarks?.[tag]) {
          bookmarks[tag] = restore(saved.bookmarks[tag]);
          bookmarkNames[tag] = validName(saved.bookmarkNames?.[tag])
            ? saved.bookmarkNames[tag]
            : "方案 " + tag;
        }
    } catch {
      damaged = true;
      toast("本地场景无法完整恢复，请先备份数据。");
    }
  let selected = state.objects[0]?.id || "",
    hovered = false,
    autoFrame = 0,
    observer,
    repaint = 0,
    applySimilar = false;
  const undo = [],
    redo = [];
  let meshes = [],
    bounds,
    shown = false;
  const active = () => state.objects.find((p) => p.id === selected);
  function persist() {
    if (damaged) {
      toast("请先在数据面板备份原记录，再重置场景。");
      return false;
    }
    return put(key, { ...state, source: base, bookmarks, bookmarkNames });
  }
  function remember() {
    undo.push({ state: clone(state), selected });
    if (undo.length > 40) undo.shift();
    redo.length = 0;
    undoBtn.disabled = false;
    redoBtn.disabled = true;
  }
  function go(from, to) {
    if (!from.length) return;
    to.push({ state: clone(state), selected });
    ({ state, selected } = from.pop());
    refresh(true);
  }
  const canvas = el("canvas", {
    class: "model-view",
    tabindex: 0,
    role: "img",
    "aria-label": "三维模型，拖动或用方向键旋转，滚轮缩放，点击选择部件",
  });
  const viewport = drawStage(canvas, kit);
  const count = txt("", "mesh-count"),
    zoomLabel = txt("100%", "zoom-value");
  const inspector = box("part-fields"),
    jointsView = box("joint-fields"),
    partsMenu = box("part-select");
  const savedViews = box("scene-slots");
  const savedHeading = txt("我的方案");
  const effectChoice = select(
    [
      ["steady", "常亮"],
      ["pulse", "呼吸"],
      ["spectrum", "流光"],
    ],
    state.effect,
    "灯效模式",
    (v) => {
      remember();
      state.light = true;
      state.effect = v;
      controls();
      redraw();
      persist();
      animate();
    },
    { class: "effect-select" },
  );
  const undoBtn = btn("撤销", () => go(undo, redo), "", { "aria-label": "撤销上一步" });
  const redoBtn = btn("重做", () => go(redo, undo));
  const wireBtn = btn("线框", () => toggle("wire"));
  const lightBtn = btn("灯光", () => toggle("light"));
  const gridBtn = btn("网格", () => toggle("grid"));
  const spinBtn = btn("自动旋转", () => toggle("auto"));
  function toggle(name) {
    if (name === "light") remember();
    state[name] = !state[name];
    controls();
    persist();
    redraw();
    animate();
  }
  function controls() {
    for (const [node, value] of [
      [wireBtn, state.wire],
      [lightBtn, state.light],
      [gridBtn, state.grid],
      [spinBtn, state.auto],
    ]) {
      node.setAttribute("aria-pressed", String(value));
      node.classList.toggle("chosen", value);
    }
    lightBtn.hidden = !state.objects.some((p) => p.finish === "light");
    effectChoice.hidden = lightBtn.hidden;
    effectChoice.value = state.effect;
    zoomLabel.textContent = Math.round(state.camera.zoom * 100) + "%";
    undoBtn.disabled = !undo.length;
    redoBtn.disabled = !redo.length;
  }
  function paint(fast = false) {
    viewport.render(
      meshes,
      bounds,
      state,
      shown ? state.objects.findIndex((p) => p.id === selected) : -1,
      fast,
    );
  }
  function redraw(fast = false) {
    if (repaint) cancelAnimationFrame(repaint);
    if (typeof requestAnimationFrame === "undefined") {
      paint();
      return;
    }
    repaint = requestAnimationFrame(() => {
      repaint = 0;
      paint(fast);
    });
  }
  function rebuild(refit = false) {
    meshes = kit.pose(state.objects, state.joints, state.angles, state.brightness);
    if (refit || !bounds) bounds = kit.bounds(meshes);
    count.textContent =
      (meshes.length === state.objects.length ? meshes.length + " 部件" : meshes.length + " 实体") +
      " · " +
      meshes.reduce((v, m) => v + m.faces.length, 0).toLocaleString("zh-CN") +
      " 面";
  }
  function animate() {
    if (autoFrame) cancelAnimationFrame(autoFrame);
    autoFrame = 0;
    const dynamic = () => state.light && !lightBtn.hidden && state.effect !== "steady";
    if ((!state.auto && !dynamic()) || typeof requestAnimationFrame === "undefined") return;
    let last = performance.now();
    const spin = (now) => {
      if (!state.auto && !dynamic()) return;
      if (now - last >= (state.auto ? 32 : 65) && !hovered && !document.hidden) {
        if (state.auto) state.camera.yaw = (state.camera.yaw + Math.min(80, now - last) * 0.018) % 360;
        paint(state.auto);
        last = now;
      }
      autoFrame = requestAnimationFrame(spin);
    };
    autoFrame = requestAnimationFrame(spin);
  }
  function refresh(refit = false) {
    rebuild(refit);
    side();
    slots();
    controls();
    paint();
    animate();
    persist();
  }
  function pick(id) {
    selected = id;
    shown = true;
    side();
    redraw();
  }
  const wrapYaw = (y) => ((y + 540) % 360) - 180;
  function orbit(dx, dy, final = false) {
    state.camera.yaw = wrapYaw(state.camera.yaw + dx);
    state.camera.pitch = clamp(state.camera.pitch + dy, -89.99, 89.99);
    redraw(!final);
    if (final) persist();
  }
  function zoom(factor) {
    state.camera.zoom = clamp(state.camera.zoom * factor, 0.35, 4, 1);
    controls();
    redraw();
    persist();
  }
  function camera(view) {
    state.auto = false;
    state.camera = defaults();
    if (view === "front") Object.assign(state.camera, { yaw: 0, pitch: 0 });
    if (view === "top") Object.assign(state.camera, { yaw: 0, pitch: 89.99 });
    shown = false;
    rebuild(true);
    controls();
    redraw();
    persist();
  }
  const pointers = new Map();
  let moved = false,
    dialDrag = null;
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (!pointers.size) {
      moved = false;
      const id = state.objects[viewport.pick(e)]?.id;
      dialDrag = state.joints.some((j) => j.driver === "brightness" && j.parts.includes(id))
        ? { y: e.clientY, start: state.brightness }
        : null;
    } else dialDrag = null;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    hovered = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (pointers.size === 2) {
      const d = distance();
      p.x = e.clientX;
      p.y = e.clientY;
      moved = true;
      if (d > 5) zoom(distance() / d);
    } else if (dialDrag && (moved || Math.abs(dy) > 2)) {
      if (!moved) remember();
      moved = true;
      state.brightness = clamp(Math.round(dialDrag.start + dialDrag.y - e.clientY), 25, 160);
      const input = jointsView.querySelector('input[aria-label="灯光亮度"]');
      if (input) {
        input.value = String(state.brightness);
        input.closest("label").querySelector("output").textContent = state.brightness + "%";
      }
      rebuild();
      redraw(true);
    } else if (!dialDrag && (moved || Math.hypot(dx, dy) > 3)) {
      moved = true;
      p.x = e.clientX;
      p.y = e.clientY;
      orbit(-dx * 0.48, dy * 0.42);
    }
  });
  function release(e) {
    if (!pointers.delete(e.pointerId) || pointers.size) return;
    hovered = false;
    dialDrag = null;
    if (!moved && e.type === "pointerup") {
      const item = state.objects[viewport.pick(e)];
      if (item) pick(item.id);
      else {
        shown = false;
        redraw();
      }
    } else {
      redraw();
      persist();
    }
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(name, release);
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0018));
    },
    { passive: false },
  );
  canvas.addEventListener("keydown", (e) => {
    const key = e.key;
    if (!/^(Arrow(Up|Down|Left|Right)|[+\-=0])$/.test(key)) return;
    e.preventDefault();
    if (key === "0") camera();
    else if (key.startsWith("Arrow"))
      orbit({ ArrowLeft: -8, ArrowRight: 8 }[key] || 0, { ArrowUp: 8, ArrowDown: -8 }[key] || 0, true);
    else zoom(key === "-" ? 1 / 1.12 : 1.12);
  });

  function add(type, copy) {
    if (state.objects.length >= limit) return toast("场景最多可放置 64 个部件。");
    if (entities(state.objects) + (copy?.repeat?.count ?? 1) > 192)
      return toast("展开后最多可放置 192 个实体。");
    const size = clamp(bounds.span * 0.19, 0.1, 80);
    const [cx, cy, cz] = bounds.center;
    const pos = [cx + size * ((state.objects.length % 4) - 1) * 0.62, cy, cz + size * 1.05].map((x) =>
      clamp(x, -500, 500),
    );
    const item = copy
      ? clone(copy)
      : {
          name: "新" + types[type],
          type,
          finish: "matte",
          color: colors[(state.objects.length + 2) % colors.length],
          position: pos,
          size: [size, type === "torus" ? size * 0.22 : size, size],
          rotation: [0, 0, 0],
        };
    if (copy) {
      item.name = item.name.slice(0, 37) + " 副本";
      item.position[0] = clamp(item.position[0] + item.size[0] * 0.7, -500, 500);
    }
    item.id = "u" + uid();
    remember();
    state.objects.push(item);
    if (copy) for (const j of state.joints) if (j.parts.includes(copy.id)) j.parts.push(item.id);
    selected = item.id;
    shown = true;
    refresh(true);
  }
  function remove(item) {
    remember();
    state.objects = state.objects.filter((p) => p.id !== item.id);
    state.joints = state.joints
      .map((j) => ({ ...j, parts: j.parts.filter((id) => id !== item.id) }))
      .filter((j) => j.parts.length);
    state.angles = Object.fromEntries(state.joints.map((j) => [j.name, state.angles[j.name] ?? 0]));
    selected = state.objects[0]?.id || "";
    shown = false;
    refresh(true);
    toast("已删除 " + item.name, () => go(undo, redo));
  }
  function fieldset(item, key, title, min, max) {
    const controls = item[key].map((value, i) => {
      const axis = "XYZ"[i];
      return el(
        "label",
        { class: "axis-field" },
        txt(axis),
        el("input", {
          type: "number",
          min,
          max,
          step: "any",
          value: +value.toFixed(3),
          "aria-label": title + axis,
          onchange: (e) => {
            if (!Number.isFinite(e.target.valueAsNumber)) {
              e.target.value = String(item[key][i]);
              return;
            }
            remember();
            item[key][i] = clamp(e.target.valueAsNumber, min, max);
            e.target.value = String(item[key][i]);
            shown = true;
            rebuild();
            redraw();
            persist();
          },
        }),
      );
    });
    return box("scene-field", txt(title), box("xyz", controls));
  }
  function slider(name, min, max, value, onslide, suffix = "°") {
    const output = el("output", {}, value + suffix);
    let started = false;
    const input = el("input", {
      type: "range",
      "aria-label": name,
      min,
      max,
      value,
      step: 1,
      oninput: (e) => {
        if (!started) {
          remember();
          started = true;
        }
        const n = e.target.valueAsNumber;
        onslide(n);
        output.textContent = n + suffix;
        rebuild(name === "键盘倾角");
        redraw(true);
      },
      onchange: () => {
        started = false;
        redraw();
        persist();
      },
    });
    return el("label", { class: "scene-slider" }, box("spread", txt(name), output), input);
  }
  function arrayEditor(item) {
    const count = item.repeat?.count ?? 1;
    const step = item.repeat?.step ?? [Math.min(100, item.size[0] * 1.12), 0, 0];
    const max = Math.min(24, 192 - entities(state.objects) + count);
    const number = el("input", {
      type: "number",
      "aria-label": "阵列数量",
      value: count,
      min: 1,
      max,
      step: 1,
    });
    const values = step.map((v, i) =>
      el("input", {
        "aria-label": "间距" + "XYZ"[i],
        type: "number",
        min: -100,
        max: 100,
        value: +v.toFixed(3),
        step: "any",
      }),
    );
    const update = () => {
      const n = number.valueAsNumber,
        gap = values.map((v) => v.valueAsNumber);
      if (!Number.isInteger(n) || n < 1 || n > max) return toast("阵列数量应在 1 到 " + max + " 之间。");
      if (n > 1 && (!validVec(gap, -100, 100) || gap.every((v) => !v)))
        return toast("请输入 −100 至 100 间的非零间距。");
      if (n === count && eq(gap, step)) return;
      remember();
      if (n > 1) item.repeat = { count: n, step: gap };
      else delete item.repeat;
      if (item.legends) item.legends = item.legends.slice(0, n);
      refresh(true);
    };
    return el(
      "details",
      { class: "mesh-array" },
      el("summary", {}, count > 1 ? "直线阵列 · " + count + " 个" : "创建直线阵列"),
      el("label", {}, txt("数量（含原件）"), number),
      txt("间距 X / Y / Z"),
      box("xyz", values),
      btn("应用阵列", update),
    );
  }
  function side() {
    const item = active();
    jointsView.replaceChildren(
      ...state.joints
        .filter((j) => j.driver !== "brightness")
        .map((j) =>
          slider(j.name, j.min, j.max, state.angles[j.name] || 0, (v) => {
            state.angles[j.name] = v;
          }),
        ),
      slider(
        "灯光亮度",
        25,
        160,
        state.brightness,
        (v) => {
          state.brightness = v;
        },
        "%",
      ),
    );
    partsMenu.replaceChildren();
    inspector.replaceChildren();
    if (!item) {
      inspector.append(el("p", {}, "场景是空的。选择一个几何体开始搭建。"));
      return;
    }
    const name = el("input", {
      "aria-label": "对象名称",
      value: item.name,
      maxlength: 42,
      onchange: (e) => {
        const val = e.target.value.trim();
        if (val && val !== item.name) {
          remember();
          item.name = val;
          renderParts();
          persist();
        }
        e.target.value = item.name;
      },
    });
    function renderParts() {
      const menu = select(
        state.objects.map((p) => [
          p.id,
          p.name + " · " + types[p.type] + (p.repeat ? " × " + p.repeat.count : ""),
        ]),
        item.id,
        "选择部件",
        pick,
      );
      partsMenu.replaceChildren(menu);
    }
    renderParts();
    const swatches = box("color-chips");
    function setColor(color) {
      if (item.color === color) return;
      remember();
      const current = item.color.toLowerCase();
      for (const p of state.objects)
        if (p === item || (applySimilar && p.color.toLowerCase() === current)) p.color = color;
      rebuild();
      paint();
      persist();
      palette();
    }
    function palette() {
      swatches.replaceChildren(
        ...colors.map((color) =>
          btn("", () => setColor(color), "swatch", {
            title: color,
            style: { backgroundColor: color },
            "aria-label": "配色 " + color,
            "aria-pressed": String(item.color.toLowerCase() === color),
          }),
        ),
        el("input", {
          type: "color",
          value: item.color,
          "aria-label": "自定义颜色",
          title: "自定义颜色",
          onchange: (e) => setColor(e.target.value),
        }),
      );
    }
    palette();
    const shape = select(Object.entries(types), item.type, "几何体", (v) => {
      remember();
      item.type = v;
      if (!linear(v)) delete item.repeat;
      if (v !== "keycap") delete item.legends;
      refresh(true);
    });
    const finish = select(
      [
        ["matte", "哑光"],
        ["metal", "金属"],
        ["light", "发光"],
      ],
      item.finish,
      "材质",
      (v) => {
        remember();
        item.finish = v;
        refresh();
      },
    );
    inspector.append(
      name,
      box("part-settings", shape, finish),
      swatches,
      el(
        "label",
        { class: "tint-group" },
        el("input", {
          type: "checkbox",
          checked: applySimilar,
          onchange: (e) => {
            applySimilar = e.target.checked;
          },
        }),
        "同时修改所有同色部件",
      ),
      fieldset(item, "size", "尺寸", 0.01, 400),
      fieldset(item, "position", "位置", -500, 500),
      fieldset(item, "rotation", "旋转", -360, 360),
    );
    if (["frustum", "torus", "keycap"].includes(item.type))
      inspector.append(
        slider(
          item.type === "torus" ? "环壁厚度" : "上端比例",
          5,
          100,
          Math.round(
            (item.ratio ?? (item.type === "torus" ? 0.2 : item.type === "keycap" ? 0.8 : 0.45)) * 100,
          ),
          (n) => {
            item.ratio = n / 100;
          },
          "%",
        ),
      );
    inspector.append(
      box(
        "scene-actions",
        btn("复制部件", () => add(item.type, item)),
        btn([icon("trash", 14), "删除"], () => remove(item), "danger", { "aria-label": "删除对象" }),
      ),
    );
    if (item.type === "keycap") {
      const n = item.repeat?.count ?? 1;
      const keyInput = el("input", {
        "aria-label": "键帽文字",
        value: (item.legends || []).join(" "),
        maxlength: n * 9,
        placeholder: n > 1 ? "按顺序填写，用空格分开" : "输入键帽字",
        onchange: (e) => {
          const labels = e.target.value.trim().split(/\s+/).filter(Boolean);
          if (labels.length > n || labels.some((v) => v.length > 8)) {
            e.target.value = (item.legends || []).join(" ");
            return toast("最多 " + n + " 个键帽，每个最多 8 个字符。");
          }
          if (eq(labels, item.legends || [])) return;
          remember();
          if (labels.length) item.legends = labels;
          else delete item.legends;
          rebuild();
          redraw();
          persist();
        },
      });
      inspector.append(
        el("label", { class: "scene-field" }, txt(n > 1 ? "键帽文字 · 空格分隔" : "键帽文字"), keyInput),
      );
    }
    if (linear(item.type)) inspector.append(arrayEditor(item));
  }
  const colorways = [
    ["海盐", ["#263955", "#e4f3fe", "#5175a5", "#ff8261", "#5bddca", "#94edff"]],
    ["苔原", ["#263d3e", "#efe8cd", "#658e7a", "#f1ae54", "#bfd798", "#fae695"]],
    ["夜航", ["#161a35", "#384473", "#282e50", "#af91ff", "#53ddf9", "#33e6ff"]],
    ["桃雾", ["#552d49", "#ffe6d9", "#c17186", "#d74066", "#eba88c", "#ff8266"]],
  ];
  function role(part, index) {
    if (part.finish === "light") return 5;
    if (part.type === "keycap") {
      if (part.id === "space" || part.size[0] > 4) return 4;
      if (/^(escape|enter)$/i.test(part.id)) return 3;
      return (part.repeat?.count ?? 0) > 5 ? 1 : 2;
    }
    if (/^(plate|rail|tray|rubber)$/i.test(part.id)) return 0;
    if (/^(marker|switch|port|nose)$/i.test(part.id)) return 3;
    if (part.id === "dial") return 2;
    if (part.finish === "metal") return 4;
    const original = base.objects.find((p) => p.id === part.id);
    const first = original ? base.objects.findIndex((p) => p.color === original.color) : index;
    return [1, 2, 3, 0, 4][first % 5];
  }
  function colorsOf(items) {
    const unique = [
      ...new Set(
        items
          .slice()
          .sort((a, b) => (b.repeat?.count ?? 1) - (a.repeat?.count ?? 1))
          .map((p) => p.color),
      ),
    ];
    return unique.slice(0, 4);
  }
  const swatchStrip = (colors) =>
    el(
      "i",
      { class: "swatch-strip", "aria-hidden": "true" },
      ...colors.map((c) => el("i", { style: { backgroundColor: c } })),
    );
  const colorwayBar = box(
    "colorway-bar",
    txt("整机配色"),
    ...colorways.map(([name, palette]) =>
      btn(
        [swatchStrip(palette.slice(0, 4)), name],
        () => {
          if (!state.objects.length) return toast("请先添加一个部件。");
          remember();
          shown = false;
          state.objects.forEach((p, i) => {
            p.color = palette[role(p, i)];
          });
          refresh();
          toast("已应用「" + name + "」配色，可撤销。");
        },
        "colorway",
        { "aria-label": "应用配色 " + name },
      ),
    ),
  );
  function slots() {
    savedHeading.textContent = "我的方案 · " + Object.keys(bookmarks).length;
    savedViews.replaceChildren(
      ...["A", "B"].map((tag) => {
        const preset = bookmarks[tag];
        const title = bookmarkNames[tag] || "方案 " + tag;
        const store = (nextName = title) => {
          bookmarks[tag] = clone(state);
          bookmarkNames[tag] = nextName.slice(0, 24) || "方案 " + tag;
          if (persist()) toast("已保存方案「" + bookmarkNames[tag] + "」");
          slots();
        };
        if (!preset)
          return btn([icon("plus", 14), "存为 " + tag], () => store("方案 " + tag), "", {
            "aria-label": "保存方案 " + tag,
          });
        return box(
          "scene-slot",
          btn(
            [swatchStrip(colorsOf(preset.objects)), txt(title, "saved-name")],
            () => {
              remember();
              state = clone(preset);
              selected = state.objects[0]?.id || "";
              shown = false;
              refresh(true);
              pocket.open = false;
              toast("已载入「" + title + "」");
            },
            "",
            {
              "aria-label": "切换到方案 " + tag,
              title: title + " · " + preset.objects.length + " 部件",
            },
          ),
          btn(
            "更新",
            () =>
              confirmBox(
                "更新「" + title + "」？",
                "这会替换这套方案保存的部件、姿态、灯光和视角。",
                store,
                "更新",
              ),
            "",
            { "aria-label": "更新方案 " + tag },
          ),
          btn(
            "改名",
            () => {
              dialog("修改方案名称", (close) => {
                const input = el("input", {
                  "data-first-field": true,
                  "aria-label": "方案名称",
                  maxlength: 24,
                  value: title,
                });
                return box(
                  "scene-confirm",
                  input,
                  box(
                    "row end",
                    btn("取消", close),
                    btn(
                      "保存名称",
                      () => {
                        const name = input.value.trim();
                        if (!name) return toast("请填写方案名称。");
                        close();
                        bookmarkNames[tag] = name.slice(0, 24);
                        persist();
                        slots();
                      },
                      "primary",
                    ),
                  ),
                );
              });
            },
            "",
            { "aria-label": "重命名方案 " + tag },
          ),
        );
      }),
    );
  }
  function confirmBox(title, message, apply, label) {
    dialog(title, (close) =>
      box(
        "scene-confirm",
        el("p", {}, message),
        box(
          "row end",
          btn("取消", close),
          btn(
            label,
            () => {
              close();
              apply();
            },
            "primary",
          ),
        ),
      ),
    );
  }
  function exportMesh(ext) {
    if (!meshes.length && ext !== "json") return toast("请先添加一个部件。");
    const file =
      ext === "json"
        ? JSON.stringify({ format: "kite.scene", version: 1, ...state }, null, 2)
        : kit[ext](meshes);
    const safeTitle =
      String(s.title || "kite-scene")
        .replace(/[\\/:*?"<>|]+/g, "-")
        .trim()
        .slice(0, 48) || "kite-scene";
    const type =
      ext === "json" ? "application/json" : ext === "glb" ? "model/gltf-binary" : "model/" + ext;
    const name = safeTitle + "." + ext;
    saveFile(file, type, name);
    const bytes = typeof file === "string" ? new Blob([file]).size : file.byteLength;
    toast(
      ext === "json"
        ? "已生成可恢复的场景文件。"
        : "已导出 " +
            name +
            " · " +
            Math.max(1, Math.round(bytes / 1024)) +
            " KB · " +
            meshes.length +
            " 个部件。",
    );
  }
  const file = el("input", {
    type: "file",
    hidden: true,
    accept: ".json,application/json",
    "aria-label": "场景 JSON 文件",
    onchange: async (e) => {
      const f = e.target.files?.[0];
      e.target.value = "";
      if (!f) return;
      try {
        if (f.size > 250000) throw Error("场景文件不能超过 250 KB");
        const data = JSON.parse(await f.text());
        if (data.format !== "kite.scene" || data.version !== 1)
          throw Error("请选择由建模工作台导出的场景 JSON");
        const next = restore(data, true);
        confirmBox(
          "载入场景？",
          "将替换工作区中的 " + state.objects.length + " 个部件，保留方案 A 和 B，可以撤销。",
          () => {
            remember();
            state = next;
            selected = state.objects[0]?.id || "";
            shown = false;
            refresh(true);
            toast("场景已载入");
          },
          "载入",
        );
      } catch (e) {
        toast(e instanceof SyntaxError ? "无法读取场景 JSON" : String(e.message).slice(0, 70));
      }
    },
  });
  const chooser = () =>
    dialog("添加几何体", (close) =>
      box(
        "shape-grid",
        Object.entries(types).map(([key, label]) =>
          btn(
            label,
            () => {
              close();
              add(key);
            },
            "",
            { "aria-label": "添加" + label },
          ),
        ),
      ),
    );
  const addControls = box(
    "shape-bar",
    ...["cube", "sphere", "cylinder"].map((type) =>
      btn([icon("plus", 13), types[type]], () => add(type), "", { "aria-label": "添加" + types[type] }),
    ),
    btn("更多", chooser, "", { "aria-label": "更多几何体" }),
  );
  const zoomControls = box(
    "mesh-zoom",
    btn("−", () => zoom(0.85), "", { "aria-label": "缩小" }),
    zoomLabel,
    btn("+", () => zoom(1 / 0.85), "", { "aria-label": "放大" }),
    tool("reset", "重置视角", () => camera()),
  );
  const stage = box(
    "mesh-stage",
    canvas,
    box(
      "mesh-top",
      count,
      box(
        "mesh-orient",
        btn("正视", () => camera("front")),
        btn("俯视", () => camera("top")),
      ),
    ),
    zoomControls,
  );
  const toolbar = box("mesh-views", wireBtn, gridBtn, spinBtn, lightBtn, effectChoice);
  const hint = txt("点击选中 · 拖动旋转 · 滚轮或双指缩放", "mesh-tip");
  const reset = () =>
    confirmBox(
      "还原初始模型？",
      "当前造型会恢复为这个版本的初始设计。已保存的 A、B 方案将保留。",
      () => {
        remember();
        state = initial();
        damaged = false;
        selected = state.objects[0]?.id || "";
        shown = false;
        refresh(true);
      },
      "还原",
    );
  const pocket = el(
    "details",
    { class: "saved-pocket" },
    el("summary", { "aria-label": "我的方案" }, savedHeading),
    box(
      "mesh-saves",
      box(
        "mesh-save-caption",
        el("strong", {}, "保存与切换"),
        txt("包含模型、灯光和视角，切换后可撤销。"),
      ),
      savedViews,
    ),
  );
  main.addEventListener("click", (e) => {
    if (!e.composedPath().includes(pocket)) pocket.open = false;
  });
  pocket.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pocket.open) {
      e.preventDefault();
      pocket.open = false;
      pocket.firstChild.focus();
    }
  });
  const exportMenu = () =>
    dialog("导出模型", (close) =>
      box(
        "mesh-formats",
        ...[
          ["glb", "GLB · 彩色模型", "保留姿态、材质和键帽字。灯效动画与相机不导出。"],
          [
            "json",
            "JSON · 可编辑场景",
            "保留当前部件、关节、灯效与视角。可在此处重新载入，不含另存方案。",
          ],
          ["obj", "OBJ · 通用网格", "包含顶点和三角面，顶点颜色取决于查看器。不含键帽字。"],
          ["stl", "STL · 二进制", "只导出几何体，Z 轴向上。打印前请检查尺寸和部件交叠。"],
        ].map(([ext, title, note]) =>
          btn(
            [box("format-copy", el("strong", {}, title), txt(note)), icon("download", 17)],
            () => {
              close();
              exportMesh(ext);
            },
            "mesh-format",
            { "aria-label": "导出 " + ext.toUpperCase() },
          ),
        ),
      ),
    );
  const files = box(
    "scene-files",
    pocket,
    btn("载入 JSON", () => file.click()),
    btn([icon("download", 15), "导出模型"], exportMenu, "primary"),
  );
  const description = box("mesh-title", el("h1", {}, s.title), el("p", {}, s.subtitle));
  const controlsBox = box(
    "mesh-side",
    box("spread", el("h2", {}, "部件参数"), box("inline-tools", undoBtn, redoBtn)),
    partsMenu,
    inspector,
  );
  const board = box(
    "mesh-board",
    box("mesh-toolbar", addControls, toolbar),
    stage,
    box("mesh-footer", hint, btn("还原初始模型", reset, "text-btn")),
    colorwayBar,
    jointsView,
  );
  main.append(box("mesh-head", description, files), box("mesh-layout", board, controlsBox), file);
  rebuild(true);
  side();
  slots();
  controls();
  paint();
  animate();
  if (!damaged) persist();
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => redraw());
    observer.observe(canvas);
  }
  return () => {
    observer?.disconnect();
    if (autoFrame) cancelAnimationFrame(autoFrame);
    if (repaint) cancelAnimationFrame(repaint);
  };
};
