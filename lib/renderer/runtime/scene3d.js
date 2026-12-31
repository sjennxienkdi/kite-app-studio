pages.scene3d = function scene3d(s, main) {
  const key = "scene3d:" + s.id;
  const seed = s.rows.map((row, i) => ({
    id: uid(),
    name: row.title || "对象 " + (i + 1),
    type: ["cube", "sphere", "cylinder"][i % 3],
    color: ["#6d8cff", "#f28d75", "#55c7a4"][i % 3],
    x: (i - 1) * 150,
    y: 0,
    z: i === 1 ? 40 : 0,
    size: i === 2 ? 92 : 112,
  }));
  const initial = get(key, null);
  let state =
    initial && Array.isArray(initial.objects) && initial.rotation && Number.isFinite(initial.zoom)
      ? initial
      : { objects: seed, rotation: { x: -18, y: 24 }, zoom: 1 };
  let selected = state.objects[0]?.id || "";
  let dragging = false;
  let last = [0, 0];
  let timer = 0;
  const title = box("scene3d-heading", el("h1", {}, s.title), el("p", {}, s.subtitle));
  const stage = el("div", {
    class: "scene3d-stage",
    tabindex: "0",
    "aria-label": "三维场景，可拖动旋转",
  });
  const world = box("scene3d-world");
  const floor = box("scene3d-floor");
  stage.append(floor, world);
  const toolbar = box(
    "scene3d-toolbar",
    btn("添加立方体", () => add("cube"), "primary"),
    btn("添加球体", () => add("sphere")),
    btn("添加圆柱体", () => add("cylinder")),
    btn(
      "线框",
      () => {
        state.wire = !state.wire;
        persist();
      },
      state.wire ? "active" : "",
    ),
    btn(
      "自动旋转",
      () => {
        state.auto = !state.auto;
        if (state.auto) startAuto();
        else stopAuto();
        persist();
      },
      state.auto ? "active" : "",
    ),
    btn("重置视角", () => {
      state.rotation = { x: -18, y: 24 };
      state.zoom = 1;
      persist();
    }),
    btn("导出 JSON", exportJSON),
    btn("导出 OBJ", exportOBJ),
  );
  const list = box("scene3d-list");
  const inspector = box("scene3d-inspector");
  const layout = box(
    "scene3d-layout",
    box("scene3d-canvas", stage, toolbar),
    box("scene3d-side", list, inspector),
  );
  main.append(title, layout);

  function persist() {
    put(key, state);
    draw();
  }
  function add(type) {
    const object = {
      id: uid(),
      name: type === "cube" ? "新立方体" : type === "sphere" ? "新球体" : "新圆柱体",
      type,
      color: type === "cube" ? "#6d8cff" : type === "sphere" ? "#f28d75" : "#55c7a4",
      x: ((state.objects.length % 3) - 1) * 150,
      y: 0,
      z: 0,
      size: 96,
    };
    state.objects = [...state.objects, object];
    selected = object.id;
    persist();
  }
  function remove(object) {
    state.objects = state.objects.filter((item) => item.id !== object.id);
    selected = state.objects[0]?.id || "";
    persist();
  }
  function update(object, keyName, value) {
    const numeric = ["x", "y", "z", "size"].includes(keyName);
    object[keyName] = numeric ? Math.max(-260, Math.min(260, Number(value) || 0)) : value;
    if (keyName === "size") object.size = Math.max(28, Math.min(180, Number(value) || 96));
    persist();
  }
  function select(object) {
    selected = object.id;
    draw();
  }
  function input(label, keyName, value, type = "text") {
    const control = el("input", {
      type,
      value: String(value ?? ""),
      min: type === "number" ? "-260" : null,
      max: type === "number" ? "260" : null,
      onchange: (event) => update(current(), keyName, event.target.value),
    });
    return el("label", {}, label, control);
  }
  function current() {
    return state.objects.find((item) => item.id === selected) || state.objects[0];
  }
  function drawInspector() {
    inspector.replaceChildren();
    const object = current();
    if (!object) {
      inspector.append(el("h3", {}, "还没有对象"), txt("先添加一个几何体", "muted small"));
      return;
    }
    const type = el("select", {
      "aria-label": "对象类型",
      onchange: (event) => update(object, "type", event.target.value),
    });
    for (const value of ["cube", "sphere", "cylinder"]) {
      const option = el(
        "option",
        { value },
        value === "cube" ? "立方体" : value === "sphere" ? "球体" : "圆柱体",
      );
      if (value === object.type) option.selected = true;
      type.append(option);
    }
    inspector.append(
      box(
        "spread",
        el("h3", {}, "对象属性"),
        btn("删除对象", () => remove(object), "danger"),
      ),
      input("名称", "name", object.name),
      el("label", {}, "形状", type),
      input("颜色", "color", object.color, "color"),
      box("scene3d-fields", input("X", "x", object.x, "number"), input("Y", "y", object.y, "number")),
      box(
        "scene3d-fields",
        input("Z", "z", object.z, "number"),
        input("尺寸", "size", object.size, "number"),
      ),
      txt("拖动左侧场景可旋转视角，滚轮可缩放。修改会自动保存在本机。", "muted small"),
    );
  }
  function drawList() {
    list.replaceChildren(
      el("h3", {}, "场景对象"),
      ...state.objects.map((object) =>
        btn(
          [el("i", { class: "scene3d-swatch", style: { background: object.color } }), object.name],
          () => select(object),
          "scene3d-item" + (object.id === selected ? " active" : ""),
          { "aria-pressed": String(object.id === selected) },
        ),
      ),
    );
  }
  function drawWorld() {
    world.style.transform =
      "rotateX(" +
      state.rotation.x +
      "deg) rotateY(" +
      state.rotation.y +
      "deg) scale(" +
      state.zoom +
      ")";
    world.classList.toggle("wire", !!state.wire);
    world.replaceChildren(
      ...state.objects.map((object) => {
        const node = el("button", {
          class: "scene3d-object " + object.type + (object.id === selected ? " selected" : ""),
          style: {
            "--x": object.x + "px",
            "--y": object.y + "px",
            "--z": object.z + "px",
            "--size": object.size + "px",
            "--color": object.color,
          },
          "aria-label": "选择" + object.name,
          onclick: (event) => {
            event.stopPropagation();
            select(object);
          },
        });
        node.append(txt(object.name, "scene3d-object-label"));
        return node;
      }),
    );
  }
  function draw() {
    drawWorld();
    drawList();
    drawInspector();
    toolbar.querySelectorAll("button").forEach((button) => {
      if (button.textContent?.includes("线框")) button.classList.toggle("active", !!state.wire);
      if (button.textContent?.includes("自动旋转")) button.classList.toggle("active", !!state.auto);
    });
  }
  function exportJSON() {
    saveFile(JSON.stringify(state.objects, null, 2), "application/json", "kite-scene.json");
  }
  function exportOBJ() {
    try {
      let vertex = 0;
      const lines = ["# Kite procedural scene"];
      const mesh = (object, points, faces) => {
        const offset = vertex;
        lines.push("o " + object.name.replace(/\s+/g, "_"));
        for (const point of points)
          lines.push(
            "v " + (object.x + point[0]) + " " + (object.y + point[1]) + " " + (object.z + point[2]),
          );
        for (const face of faces) lines.push("f " + face.map((n) => n + offset).join(" "));
        vertex += points.length;
      };
      for (const object of state.objects) {
        const r = object.size / 2;
        if (object.type === "sphere") {
          const points = [
            [0, r, 0],
            [0, -r, 0],
          ];
          const faces = [];
          const sides = 12,
            rings = 6;
          for (let ring = 1; ring < rings; ring++) {
            const phi = (Math.PI * ring) / rings;
            for (let side = 0; side < sides; side++) {
              const theta = (Math.PI * 2 * side) / sides;
              points.push([
                Math.cos(theta) * Math.sin(phi) * r,
                Math.cos(phi) * r,
                Math.sin(theta) * Math.sin(phi) * r,
              ]);
            }
          }
          for (let side = 0; side < sides; side++) faces.push([1, 3 + side, 3 + ((side + 1) % sides)]);
          for (let ring = 0; ring < rings - 2; ring++) {
            const from = 3 + ring * sides;
            const next = from + sides;
            for (let side = 0; side < sides; side++) {
              const a = from + side,
                b = from + ((side + 1) % sides),
                c = next + ((side + 1) % sides),
                d = next + side;
              faces.push([a, b, c, d]);
            }
          }
          const last = 3 + (rings - 2) * sides;
          for (let side = 0; side < sides; side++)
            faces.push([last + side, last + ((side + 1) % sides), 2]);
          mesh(object, points, faces);
        } else if (object.type === "cylinder") {
          const sides = 16,
            h = object.size * 0.41,
            points = [],
            faces = [];
          for (const y of [-h, h])
            for (let side = 0; side < sides; side++) {
              const angle = (Math.PI * 2 * side) / sides;
              points.push([Math.cos(angle) * r, y, Math.sin(angle) * r]);
            }
          for (let side = 0; side < sides; side++) {
            const next = (side + 1) % sides;
            faces.push([1 + side, 1 + next, 1 + sides + next, 1 + sides + side]);
          }
          faces.push(Array.from({ length: sides }, (_, i) => sides - i));
          faces.push(Array.from({ length: sides }, (_, i) => sides + 1 + i));
          mesh(object, points, faces);
        } else {
          const h = r;
          mesh(
            object,
            [
              [-h, -h, -h],
              [h, -h, -h],
              [h, h, -h],
              [-h, h, -h],
              [-h, -h, h],
              [h, -h, h],
              [h, h, h],
              [-h, h, h],
            ],
            [
              [1, 2, 3, 4],
              [5, 8, 7, 6],
              [1, 5, 6, 2],
              [2, 6, 7, 3],
              [3, 7, 8, 4],
              [5, 1, 4, 8],
            ],
          );
        }
      }
      saveFile(lines.join("\n") + "\n", "model/obj", "kite-scene.obj");
    } catch {
      toast("OBJ 导出失败，请先重置场景后重试");
    }
  }
  function startAuto() {
    stopAuto();
    timer = window.setInterval(() => {
      state.rotation.y = (state.rotation.y + 1) % 360;
      drawWorld();
    }, 40);
  }
  function stopAuto() {
    if (timer) window.clearInterval(timer);
    timer = 0;
  }
  stage.addEventListener("pointerdown", (event) => {
    dragging = true;
    last = [event.clientX, event.clientY];
    stage.setPointerCapture?.(event.pointerId);
  });
  stage.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    state.rotation.y += (event.clientX - last[0]) * 0.45;
    state.rotation.x -= (event.clientY - last[1]) * 0.45;
    state.rotation.x = Math.max(-80, Math.min(30, state.rotation.x));
    last = [event.clientX, event.clientY];
    drawWorld();
  });
  stage.addEventListener("pointerup", () => {
    dragging = false;
    persist();
  });
  stage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      state.zoom = Math.max(0.6, Math.min(1.6, state.zoom - event.deltaY * 0.001));
      drawWorld();
      persist();
    },
    { passive: false },
  );
  if (state.auto) startAuto();
  draw();
  return stopAuto;
};
