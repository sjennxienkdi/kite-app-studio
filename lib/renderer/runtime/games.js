function gameShell(s, main, content) {
  main.classList.add("game");
  main.append(box("game-title", el("h1", {}, s.title), el("p", {}, s.subtitle)), content);
}
function shuffled(a) {
  const result = a.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
pages.memory = (s, main) => {
  const key = "memory:" + s.id;
  const tiles = ["🌿", "🌻", "🌷", "🍄", "🌵", "🍁", "🌳", "🌸"];
  const init = () => ({
    deck: shuffled([...tiles, ...tiles]),
    done: [],
    open: [],
    moves: 0,
    start: null,
    seconds: 0,
    best: null,
  });
  let state = get(key, init());
  const game = box("stack");
  gameShell(s, main, game);
  const clock = txt("0 秒", "muted");
  let timeout;
  function elapsed() {
    return state.start ? Math.floor((Date.now() - state.start) / 1000) : state.seconds;
  }
  function tick() {
    clock.textContent = elapsed() + " 秒";
  }
  const timer = setInterval(tick, 500);
  function next() {
    clearTimeout(timeout);
    state = { ...init(), best: state.best };
    draw();
  }
  function reveal(i) {
    if (state.open.length >= 2 || state.done.includes(i) || state.open.includes(i)) return;
    if (!state.start) state.start = Date.now();
    state.open.push(i);
    if (state.open.length === 2) {
      state.moves++;
      const [a, b] = state.open;
      if (state.deck[a] === state.deck[b]) {
        state.done.push(a, b);
        state.open = [];
      }
      if (state.done.length === state.deck.length) {
        state.seconds = elapsed();
        state.start = null;
        state.best = Math.min(state.best || Infinity, state.moves);
      }
    }
    draw();
  }
  function draw() {
    tick();
    put(key, state);
    const grid = box("tile-grid");
    state.deck.forEach((t, i) => {
      const done = state.done.includes(i),
        visible = done || state.open.includes(i);
      grid.append(
        btn(
          visible ? t : icon("leaf", 25),
          () => reveal(i),
          "tile " + (done ? "matched" : visible ? "revealed" : ""),
          {
            "aria-label": "卡片 " + (i + 1) + (visible ? " " + t : ""),
            disabled: done,
          },
        ),
      );
    });
    game.replaceChildren(
      box(
        "spread",
        box("row", txt("翻牌 " + state.moves + " 步"), clock),
        btn([icon("reset"), "重新开始"], next),
      ),
      grid,
      box(
        "spread",
        txt("已配对 " + state.done.length / 2 + " / 8"),
        txt("最佳成绩 " + (state.best ? state.best + " 步" : "—"), "muted"),
      ),
    );
    if (state.done.length === state.deck.length)
      game.prepend(box("panel spread", el("h2", {}, "全部配对成功！"), btn("再玩一局", next, "primary")));
    if (state.open.length === 2)
      timeout = setTimeout(() => {
        state.open = [];
        draw();
      }, 720);
  }
  draw();
  return () => {
    clearTimeout(timeout);
    clearInterval(timer);
  };
};

pages.picker = (s, main) => {
  const key = "wheel:" + s.id;
  let { items, recent } = get(key, { items: s.rows.map((r) => r.title), recent: [] });
  const content = box("stack"),
    drawArea = box("dial");
  gameShell(s, main, content);
  let spin = 0,
    busy = false,
    timer;
  function draw() {
    put(key, { items, recent });
    const n = items.length;
    const colors = items.map(
      (x, i) =>
        "hsl(" +
        (((i * 360) / n + 12) % 360) +
        " 76% 75%) " +
        (i * 360) / n +
        "deg " +
        ((i + 1) * 360) / n +
        "deg",
    );
    drawArea.style.background = n ? "conic-gradient(" + colors.join(",") + ")" : "var(--sub)";
    drawArea.style.transition = "none";
    drawArea.style.transform = "rotate(0deg)";
    drawArea.replaceChildren(
      ...items.map((label, i) =>
        el("b", { style: { transform: "rotate(" + ((i + 0.5) * 360) / n + "deg)" } }, label.slice(0, 6)),
      ),
    );
    const result = el("strong", {}, recent.length ? "上次选中 · " + recent[0] : "准备好了吗？");
    const go = btn(
      "转一下",
      () => {
        if (busy || n < 2) return;
        busy = true;
        go.disabled = true;
        const pick = Math.floor(Math.random() * n);
        spin += 5;
        result.textContent = "选择中…";
        drawArea.style.transition = "transform 2.2s cubic-bezier(.13,.71,.14,1)";
        drawArea.style.transform = "rotate(" + (spin * 360 - ((pick + 0.5) * 360) / n) + "deg)";
        timer = setTimeout(() => {
          recent = [items[pick], ...recent].slice(0, 10);
          busy = false;
          put(key, { items, recent });
          go.disabled = false;
          result.textContent = "就是它 · " + items[pick];
          history.textContent = "最近选择：" + recent.join(" · ");
        }, 2260);
      },
      "primary",
      { disabled: n < 2 },
    );
    const input = el("input", {
      placeholder: "添加选项",
      maxlength: 26,
      required: true,
      "aria-label": "新选项",
    });
    const history = el(
      "p",
      { class: "small" },
      recent.length ? "最近选择：" + recent.join(" · ") : "至少需要两个选项",
    );
    content.replaceChildren(
      box("wheel-wrap", drawArea),
      box("row centered", result, go),
      box(
        "panel stack",
        el(
          "form",
          {
            class: "row",
            onsubmit: (e) => {
              e.preventDefault();
              if (busy) return;
              const v = input.value.trim();
              if (v && n < 14 && !items.includes(v)) {
                items.push(v);
                draw();
              } else toast("请输入不同的选项，最多 14 项");
            },
          },
          input,
          el("button", { type: "submit" }, "添加"),
        ),
        box(
          "row wrap",
          ...items.map((item, i) =>
            btn(
              [item, icon("close", 14)],
              () => {
                if (!busy) {
                  items.splice(i, 1);
                  draw();
                }
              },
              "",
              { "aria-label": "移除" + item },
            ),
          ),
        ),
        history,
      ),
    );
  }
  draw();
  return () => clearTimeout(timer);
};

pages.quiz = pages.flashcards = (s, main) => {
  const quiz = s.kind === "quiz",
    key = "study:" + s.id;
  const data = get(key, {
    rows: s.rows.map((r) => ({ ...r, id: uid() })),
    i: 0,
    correct: [],
    selected: "",
    best: 0,
  });
  const game = box("stack");
  gameShell(s, main, game);
  function reset() {
    data.i = 0;
    data.correct = [];
    data.selected = "";
    draw();
  }
  function next() {
    data.i++;
    data.selected = "";
    draw();
  }
  function manage() {
    dialog("管理" + s.item, (close) => {
      const edit = (r) =>
        editor(
          s,
          r,
          (next) => {
            if (r) Object.assign(r, next);
            else data.rows.push(next);
            close();
            reset();
          },
          () => {
            data.rows = data.rows.filter((x) => x !== r);
            close();
            reset();
          },
        );
      return box(
        "stack",
        ...data.rows.map((r) =>
          box(
            "spread",
            txt(r.title),
            tool("edit", "编辑" + r.title, () => edit(r)),
          ),
        ),
        btn("添加" + s.item, () => edit(null), "primary"),
      );
    });
  }
  function draw() {
    const r = data.rows[data.i],
      total = data.rows.length;
    const panel = box("panel study");
    if (!total) panel.append(btn("添加内容", manage, "primary"));
    else if (!r) {
      data.best = Math.max(data.best, data.correct.length);
      panel.append(
        el(
          "h2",
          {},
          quiz
            ? "本轮得分 " + Math.round((data.correct.length / total) * 100) + " 分"
            : "已掌握 " + data.correct.length + " / " + total,
        ),
        el("p", {}, quiz ? "答对 " + data.correct.length + " / " + total : "本轮已结束"),
        ...data.rows
          .filter((item) => !data.correct.includes(item.id))
          .map((item) => box("row wrap", el("b", {}, item.title), txt(item.answer, "accent"))),
        btn("重新开始", reset, "primary"),
      );
    } else {
      panel.append(el("h2", {}, r.title));
      if (quiz) {
        const options = shuffled([
          ...new Set([r.answer, ...(r.wrong || "").split(/[、，,]/).filter(Boolean)]),
        ]);
        for (const value of options)
          panel.append(
            btn(
              value,
              () => {
                if (data.selected) return;
                data.selected = value;
                if (value === r.answer) data.correct.push(r.id);
                draw();
              },
              data.selected
                ? value === r.answer
                  ? "correct"
                  : value === data.selected
                    ? "incorrect"
                    : ""
                : "",
              { "aria-disabled": String(!!data.selected) },
            ),
          );
        if (data.selected)
          panel.append(el("p", {}, data.selected === r.answer ? "回答正确" : "正确答案：" + r.answer));
      } else {
        if (data.selected)
          panel.append(
            el("p", {}, r.answer),
            btn(
              "已经掌握",
              () => {
                data.correct.push(r.id);
                next();
              },
              "primary",
            ),
          );
        else
          panel.append(
            btn(
              "翻转卡片",
              () => {
                data.selected = "show";
                draw();
              },
              "primary",
            ),
          );
      }
      if (data.selected)
        panel.append(
          btn(
            quiz ? (data.i === total - 1 ? "查看结果" : "下一题") : "稍后复习",
            next,
            quiz ? "primary" : "",
          ),
        );
    }
    put(key, data);
    game.replaceChildren(
      box(
        "spread",
        txt("进度 " + Math.min(total, data.i + 1) + " / " + total),
        btn("管理" + s.item, manage),
      ),
      panel,
    );
  }
  draw();
};

pages.calculator = (s, main) => {
  const key = "calc:" + s.id;
  const a = get(key, { v: "0", left: null, op: "", pending: false, history: [] });
  const display = box("panel stack calc"),
    screen = el("output", {}),
    trail = txt("", "muted"),
    past = box("stack");
  gameShell(s, main, box("stack", display, past));
  const operations = {
    "＋": (x, y) => x + y,
    "−": (x, y) => x - y,
    "×": (x, y) => x * y,
    "÷": (x, y) => x / y,
  };
  function clear() {
    Object.assign(a, { v: "0", left: null, op: "", pending: false });
  }
  function calculate() {
    if (!a.op || a.left === null) return;
    const v = operations[a.op](a.left, Number(a.v));
    if (!Number.isFinite(v)) {
      clear();
      toast("结果无效，请检查除数");
      return;
    }
    const result = String(Number(v.toPrecision(12)));
    a.history.unshift(a.left + " " + a.op + " " + a.v + " = " + result);
    a.history.length = Math.min(8, a.history.length);
    a.v = result;
    a.left = null;
    a.op = "";
    a.pending = true;
  }
  function press(t) {
    if (t === "AC") clear();
    else if (t === "⌫") a.v = a.v.slice(0, -1).replace(/^-$/, "") || "0";
    else if (t === "%") a.v = String(Number(a.v) / 100);
    else if (t === "±") a.v = String(-Number(a.v));
    else if (t === "=") calculate();
    else if (operations[t]) {
      if (a.op && !a.pending) calculate();
      a.op = t;
      a.left = Number(a.v);
      a.pending = true;
    } else {
      if (a.pending) {
        a.v = "0";
        a.pending = false;
      }
      if (t === ".") {
        if (!a.v.includes(".")) a.v += ".";
      } else if (a.v.length < 14) a.v = a.v === "0" ? t : a.v + t;
    }
    update();
  }
  function update() {
    put(key, a);
    screen.textContent = a.v;
    trail.textContent = a.op ? a.left + " " + a.op : "";
    past.replaceChildren(...a.history.map((v) => el("p", { class: "small" }, v)));
  }
  display.append(
    trail,
    screen,
    box(
      "pad",
      ...[
        "AC",
        "⌫",
        "%",
        "÷",
        "7",
        "8",
        "9",
        "×",
        "4",
        "5",
        "6",
        "−",
        "1",
        "2",
        "3",
        "＋",
        "±",
        "0",
        ".",
        "=",
      ].map((t) => btn(t, () => press(t), t === "=" ? "primary" : operations[t] ? "accent" : "")),
    ),
  );
  update();
};

pages.drawing = (s, main) => {
  const key = "paint:" + s.id;
  const canvas = el("canvas", { width: 960, height: 640, "aria-label": "绘图区域" });
  const ctx = canvas.getContext("2d");
  const color = el("input", {
    type: "color",
    value: s.options.color || APP.accent,
    "aria-label": "画笔颜色",
  });
  const size = el("input", { type: "range", min: 1, max: 48, value: 8, "aria-label": "画笔粗细" });
  const undo = [],
    redo = [];
  const clear = () => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };
  let erasing = false;
  const save = () => put(key, canvas.toDataURL("image/png"));
  const remember = () => {
    undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undo.length > 14) undo.shift();
    redo.length = 0;
  };
  const move = (from, to) => {
    if (!from.length) return;
    to.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    ctx.putImageData(from.pop(), 0, 0);
    save();
  };
  clear();
  const saved = get(key, null);
  if (saved) {
    const image = new Image();
    image.onload = () => ctx.drawImage(image, 0, 0);
    image.src = saved;
  }
  const xy = (e) => {
    const rect = canvas.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * canvas.width) / rect.width,
      ((e.clientY - rect.top) * canvas.height) / rect.height,
    ];
  };
  let prev = null;
  function stroke(e) {
    if (!prev) return;
    const p = xy(e);
    ctx.lineWidth = Number(size.value) * (erasing ? 2 : 1);
    ctx.strokeStyle = erasing ? "#fff" : color.value;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(...prev);
    ctx.lineTo(p[0] + 0.001, p[1]);
    ctx.stroke();
    prev = p;
  }
  canvas.onpointerdown = (e) => {
    remember();
    canvas.setPointerCapture(e.pointerId);
    prev = xy(e);
    stroke(e);
  };
  canvas.onpointermove = stroke;
  canvas.onlostpointercapture = () => {
    prev = null;
    save();
  };
  const erase = btn("橡皮擦", () => {
    erasing = !erasing;
    erase.classList.toggle("primary", erasing);
  });
  color.oninput = () => {
    erasing = false;
    erase.classList.remove("primary");
  };
  const exportArt = () => canvas.toBlob((blob) => saveFile(blob, "image/png", "我的画作.png"));
  gameShell(
    s,
    main,
    box(
      "panel stack",
      box(
        "row wrap",
        color,
        size,
        erase,
        btn("撤销", () => move(undo, redo)),
        btn("重做", () => move(redo, undo)),
        btn("清空", () => {
          remember();
          clear();
          save();
        }),
        btn("导出 PNG", exportArt, "primary"),
      ),
      canvas,
    ),
  );
};
