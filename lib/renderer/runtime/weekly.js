// A read-only report over the task store. It never replays filtered rows
// or treats an old record's due date as its completion date.
function attachWeekly(main, tools, section, getRows, done, status, stat) {
  const tab = btn(section.view === "board" ? "任务看板" : "任务列表", () => switchTo(false));
  const summary = btn("本周周报", () => switchTo(true));
  const pane = box("weekly-report");
  const tabs = box("segments weekly-tabs", tab, summary);
  const content = [...main.children].slice(1);
  const output = btn(
    [icon("download"), "导出周报"],
    () => {
      const { start, text } = render();
      saveFile(text, "text/plain", "周报-" + start + ".txt");
    },
    "primary",
  );
  tools.after(output);
  main.children[0].after(tabs);
  main.append(pane);
  let active = false;
  function switchTo(show) {
    active = show;
    for (const node of [...content, tools]) node.classList.toggle("weekly-hidden", show);
    for (const node of [pane, output]) node.classList.toggle("weekly-hidden", !show);
    [tab, summary].forEach((control, i) => {
      const selected = i === Number(show);
      control.classList.toggle("active", selected);
      control.setAttribute("aria-pressed", String(selected));
    });
    if (show) render();
  }
  function render() {
    const now = currentDate();
    const offset = -((now.getDay() + 6) % 7);
    const start = day(offset, now),
      end = day(offset + 6, now);
    const inWeek = (date) => typeof date === "string" && date >= start && date <= day(0, now);
    const rows = getRows();
    const added = rows.filter((r) => inWeek(r._createdDay));
    const finished = rows.filter((r) => done(r) && inWeek(r._completedDay));
    const pending = rows.filter((r) => !done(r));
    const moving = pending.filter((r) => status && r.stage !== status.options[0]);
    const waiting = pending.filter((r) => !status || r.stage === status.options[0]);
    const owner = (r) => String(r.owner || "未分配");
    const title = start + " 至 " + end;
    const summaryLine =
      "本周新增 " +
      added.length +
      " · 本周完成 " +
      finished.length +
      " · 正在进行 " +
      moving.length +
      " · 待开始 " +
      waiting.length;
    const scope =
      "按全部现有任务汇总，不受筛选影响。新增和完成按实际操作日期计算，重新打开的任务不计入完成。";
    const lines = [section.title + " · 本周周报", title, summaryLine, scope];
    const groups = [
      ["本周完成", finished],
      ["进行中", moving],
      ["待开始", waiting],
      ["本周新增", added],
    ];
    const people = new Map();
    for (const r of rows) {
      const name = owner(r);
      if (!people.has(name)) people.set(name, { finished: 0, open: 0 });
      const item = people.get(name);
      if (!done(r)) item.open++;
      else if (inWeek(r._completedDay)) item.finished++;
    }
    const names = [...people].filter(([, p]) => p.finished || p.open);
    const ownerPanel = box("panel weekly-owners", el("h3", {}, "按负责人"));
    if (names.length && section.fields.some((f) => f.key === "owner")) {
      lines.push("", "按负责人");
      for (const [name, p] of names) {
        const label = "本周完成 " + p.finished + " · 未完成 " + p.open;
        ownerPanel.append(box("spread weekly-line", txt(name), txt(label, "small muted")));
        lines.push(name + " · " + label);
      }
    }
    const grid = box("weekly-grid");
    for (const [label, data] of groups) {
      const group = box(
        "panel weekly-section",
        box("spread", el("h3", {}, label), txt(data.length + " 项", "muted small")),
      );
      lines.push("", label + "（" + data.length + "）");
      if (!data.length) group.append(txt("暂无任务", "muted small"));
      for (const r of data) {
        const info = [
          r.owner,
          r.priority,
          label === "本周新增"
            ? r._createdDay
            : label === "本周完成"
              ? r._completedDay
              : r.date && "截止 " + r.date,
        ]
          .filter(Boolean)
          .join(" · ");
        group.append(box("weekly-line", txt(r.title), info && txt(info, "muted small")));
        lines.push("- " + r.title + (info ? " · " + info : ""));
      }
      grid.append(group);
    }
    pane.replaceChildren(
      box("spread", el("h2", {}, title), txt("周一至周日", "small muted")),
      box(
        "stats",
        stat("本周新增", added.length),
        stat("本周完成", finished.length, "", "featured"),
        stat("进行中", moving.length),
        stat("待开始", waiting.length),
      ),
      txt(scope, "muted small"),
      grid,
    );
    if (ownerPanel.children.length > 1) pane.append(ownerPanel);
    return { start, text: lines.join("\n") };
  }
  switchTo(false);
  return () => {
    if (active) render();
  };
}
