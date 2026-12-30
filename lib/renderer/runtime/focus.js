pages.focus = (s, main) => {
  main.classList.add("special");
  const key = "clock:" + s.id,
    { minutes, rest } = s.options;
  const basis = minutes + ":" + rest;
  const state = get(key, {});
  const today = day();
  if (state.basis !== basis)
    Object.assign(state, { minutes, rest, remaining: minutes * 60, basis, break: false, until: 0 });
  if (state.date !== today) Object.assign(state, { date: today, total: 0, count: 0 });
  let audio = null;
  const length = () => 60 * (state.break ? state.rest : state.minutes);
  const left = () =>
    state.until ? Math.max(0, Math.ceil((state.until - Date.now()) / 1000)) : state.remaining;
  const persist = () => put(key, state);
  function reset(breaking = state.break) {
    state.break = breaking;
    state.until = 0;
    state.remaining = length();
    persist();
    draw();
  }
  function toggle() {
    if (state.until) {
      state.remaining = left();
      state.until = 0;
    } else state.until = Date.now() + state.remaining * 1000;
    persist();
    draw();
  }
  function tick() {
    const screen = $(".clock-text");
    if (!screen) return;
    const value = left();
    if (value <= 0) {
      if (!state.break) {
        state.total += state.minutes;
        state.count++;
      }
      const message = state.break ? "休息结束，开始下一次专注" : "已完成专注，休息一下吧";
      reset(!state.break);
      toast(message);
      return;
    }
    screen.textContent =
      String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");
    $(".clock-line").style.width = (value / length()) * 100 + "%";
  }
  function adjust() {
    dialog("时长设置", (close) => {
      const time = (value, max, label) =>
        el("input", { type: "number", value, min: 1, max, required: true, "aria-label": label });
      const work = time(state.minutes, 180, "专注分钟"),
        pause = time(state.rest, 60, "休息分钟");
      return el(
        "form",
        {
          class: "stack",
          onsubmit: (e) => {
            e.preventDefault();
            state.minutes = Number(work.value);
            state.rest = Number(pause.value);
            close();
            reset();
          },
        },
        el("label", {}, "专注时长（分钟）", work),
        el("label", {}, "休息时长（分钟）", pause),
        el("p", { class: "small" }, "保存后会重置当前倒计时。"),
        el("button", { class: "primary" }, "保存设置"),
      );
    });
  }
  function noise() {
    if (audio) {
      audio.close();
      audio = null;
      draw();
      return;
    }
    try {
      audio = new AudioContext();
      const b = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
      const arr = b.getChannelData(0);
      let n = 0;
      for (let i = 0; i < arr.length; i++) {
        n = (n + 0.025 * (Math.random() * 2 - 1)) / 1.025;
        arr[i] = n * 0.55;
      }
      const source = audio.createBufferSource();
      source.buffer = b;
      source.loop = true;
      source.connect(audio.destination);
      source.start();
      audio.resume();
      draw();
    } catch {
      toast("当前浏览器不支持背景音");
    }
  }
  function draw() {
    const panel = box(
      "focus-scene",
      box(
        "spread",
        box("row", icon("time", 23), el("strong", {}, s.title)),
        box(
          "row",
          btn([icon("sound"), audio ? "关闭白噪音" : "白噪音"], noise, audio ? "selected" : ""),
          btn("时长设置", adjust),
        ),
      ),
      box(
        "clock-face",
        box(
          "row modes",
          btn("专注时间", () => reset(false), state.break ? "" : "selected"),
          btn("短休息", () => reset(true), state.break ? "selected" : ""),
        ),
        el("div", { class: "clock-text", role: "timer" }),
        box("clock-progress", box("clock-line")),
        box(
          "row",
          btn(
            [
              icon(state.until ? "pause" : "play"),
              state.until
                ? "暂停"
                : state.remaining < length()
                  ? "继续"
                  : state.break
                    ? "开始休息"
                    : "开始专注",
            ],
            toggle,
            "go",
          ),
          tool("reset", "重置", () => reset()),
        ),
      ),
      box("stats-foot", txt("今日完成 " + state.count + " 次"), txt("累计专注 " + state.total + " 分钟")),
    );
    showScene(panel, s.options.art);
    main.replaceChildren(panel);
    tick();
  }
  function showScene(node, art) {
    node.style.backgroundImage = 'url("' + ART[art] + '")';
  }
  draw();
  persist();
  const timer = setInterval(tick, 300);
  return () => {
    clearInterval(timer);
    audio?.close();
  };
};
