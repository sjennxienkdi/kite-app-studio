pages.records = function records(s, main) {
  const key = "records:" + s.id;
  let rows = get(key, null);
  if (!Array.isArray(rows)) {
    rows = seed(s);
    put(key, rows);
  }
  const { kind, options: o, fields } = s;
  // A manual override belongs to its planned budget. Style-only edits keep
  // it, but a new amount in the conversation must immediately take effect.
  const savedBudget = kind === "ledger" ? get(key + ":budget", null) : null;
  if (typeof savedBudget === "number") put(key + ":budget", { base: o.budget, value: savedBudget });
  const manualBudget =
    typeof savedBudget === "number"
      ? savedBudget
      : savedBudget?.base === o.budget
        ? savedBudget.value
        : null;
  let q = "",
    filter = {},
    order = "",
    favorites = false,
    selectedDate = "",
    month = new Date(),
    taskStatus = "",
    budget = Number.isFinite(manualBudget) ? manualBudget : o.budget;
  let weekOffset = 0,
    dateRange = "";
  const dateField = fields.find((f) => f.type === "date");
  const amountField = fields.find((f) => f.type === "number");
  const useAverage =
    amountField &&
    /评分|分数|成绩|年龄|体重|身高|温度|单价|比率|百分比|^(score|rating|age|temperature)$/i.test(
      amountField.label,
    );
  const measured = (row) =>
    !!amountField &&
    String(row[amountField.key] ?? "").trim() !== "" &&
    Number.isFinite(Number(row[amountField.key]));
  const status = fields.find((f) => f.key === "stage" && f.type === "select");
  const groupField =
    fields.find((f) => f.key === "category") || status || fields.find((f) => f.type === "select");
  const dataNum = (r, f) => (Number.isFinite(Number(r[f])) ? Number(r[f]) : 0);
  // A task can switch between a list with checkboxes and a board with stages.
  // Keep both representations synchronized, including after a version restore.
  if (status)
    for (const row of rows) {
      if (kind === "tasks" && row.done) row.stage = status.options.at(-1);
      else if (
        !status.options.includes(row.stage) ||
        (kind === "tasks" && row.done === false && row.stage === status.options.at(-1))
      )
        row.stage = status.options[0];
    }
  const checked = (r) => r.checks?.includes(day());
  const done = (r) =>
    kind === "habit" ? checked(r) : status ? r.stage === status.options.at(-1) : r.done;
  const isCheck = kind === "tasks" || kind === "habit";
  const hasBudget = kind === "ledger";
  const list = box("results"),
    insight = box("insights"),
    toolbar = box("toolbar");
  let ledgerPeriod = "all";
  const heading = box("heading", el("h1", {}, s.title), el("p", {}, s.subtitle));
  const add = btn([icon("plus", 19), "添加" + s.item], () => edit(null), "primary");
  const tools = box(
    "row",
    o.export &&
      btn([icon("download"), "导出"], downloadCSV, "", { "aria-label": "导出 CSV", title: "导出 CSV" }),
    add,
  );
  main.classList.toggle("compact", o.compact);
  main.append(box("spread record-head", heading, tools), insight, toolbar, list);

  // Capture dates on real events only. Legacy rows and examples have no
  // known creation date. Undoing a removal is not a new completion.
  const trackTasks = kind === "kanban" || kind === "tasks";
  const wasDone = new WeakMap();
  if (trackTasks) for (const r of rows) wasDone.set(r, !!done(r));
  const report =
    o.weekly && trackTasks ? attachWeekly(main, tools, s, () => rows, done, status, stat) : null;
  function save() {
    if (trackTasks)
      for (const r of rows) {
        const completed = !!done(r);
        if (wasDone.get(r) !== completed) {
          if (completed) r._completedDay = day();
          else delete r._completedDay;
          wasDone.set(r, completed);
        }
      }
    if (kind === "tasks" && status) for (const row of rows) row.done = done(row);
    put(key, rows);
    draw();
  }
  function remove(row) {
    const index = rows.indexOf(row);
    rows = rows.filter((r) => r.id !== row.id);
    makeToolbar();
    save();
    toast("已删除" + s.item, () => {
      rows.splice(index, 0, row);
      makeToolbar();
      save();
    });
  }
  function edit(row, defaults = {}) {
    if (selectedDate && dateField) defaults[dateField.key] = selectedDate;
    editor(
      s,
      row,
      (next) => {
        if (row) Object.assign(row, next, { example: false });
        else {
          if (trackTasks) next._createdDay = day();
          rows.unshift(next);
          q = dateRange = "";
          filter = {};
          taskStatus = "";
          favorites = false;
          ledgerPeriod = "all";
          if (dateField && next[dateField.key] !== selectedDate) selectedDate = "";
        }
        if (hasBudget && !rows.some((r) => r.date?.startsWith(ledgerPeriod))) ledgerPeriod = "all";
        makeToolbar();
        save();
        toast(row ? "修改已保存" : s.item + "已添加");
      },
      row ? () => remove(row) : null,
      defaults,
    );
  }
  function markDay(r, d) {
    r.checks = r.checks || [];
    if (r.checks.includes(d)) r.checks = r.checks.filter((x) => x !== d);
    else r.checks.push(d);
    save();
  }
  function toggle(r) {
    if (kind === "habit") return markDay(r, day());
    if (status) r.stage = done(r) ? status.options[0] : status.options.at(-1);
    else r.done = !r.done;
    save();
  }
  function streak(r) {
    const days = new Set(r.checks || []);
    let count = 0;
    const from = days.has(day()) ? 0 : -1;
    while (days.has(day(from - count))) count++;
    return count;
  }
  function getFiltered() {
    const today = day(),
      horizon = day(6);
    const matchesDate = (r) => {
      if (!dateRange || !dateField) return true;
      const d = r[dateField.key];
      if (dateRange === "late") return !!d && d < today && !done(r);
      if (dateRange === "week") return d >= today && d <= horizon;
      if (dateRange === "none") return !d;
      return d === dateRange;
    };
    const a = rows.filter(
      (r) =>
        (!q ||
          fields.some((f) =>
            String(r[f.key] || "")
              .toLowerCase()
              .includes(q.toLowerCase()),
          )) &&
        (!favorites || r.star) &&
        matchesDate(r) &&
        (!selectedDate || !dateField || r[dateField.key] === selectedDate) &&
        (!taskStatus || !!done(r) === (taskStatus === "已完成")) &&
        (!hasBudget || ledgerPeriod === "all" || r.date?.startsWith(ledgerPeriod)) &&
        Object.entries(filter).every(([k, v]) => !v || r[k] === v),
    );
    if (order === "priority") {
      const priorities = fields.find((f) => f.key === "priority")?.options ?? [];
      a.sort((x, y) => priorities.indexOf(y.priority) - priorities.indexOf(x.priority));
    } else if (order === "az") a.sort((x, y) => x.title.localeCompare(y.title, "zh-CN"));
    else if (order === "amount" && amountField)
      a.sort(
        (x, y) =>
          Number(measured(y)) - Number(measured(x)) ||
          dataNum(y, amountField.key) - dataNum(x, amountField.key),
      );
    else if (order === "date" && dateField)
      a.sort((x, y) => (x[dateField.key] || "9999").localeCompare(y[dateField.key] || "9999"));
    else if (order === "open") a.sort((x, y) => Number(!!done(x)) - Number(!!done(y)));
    if (o.favorites) a.sort((x, y) => Number(!!y.star) - Number(!!x.star));
    return a;
  }
  function makeToolbar() {
    toolbar.replaceChildren();
    if (isCheck)
      toolbar.append(
        box(
          "segments",
          ...["", "未完成", "已完成"].map((t) =>
            btn(
              t || "全部",
              () => {
                taskStatus = t;
                makeToolbar();
                draw();
              },
              t === taskStatus ? "active" : "",
              { "aria-pressed": String(t === taskStatus) },
            ),
          ),
        ),
      );
    if (o.search)
      toolbar.append(
        box(
          "search",
          icon("search"),
          el("input", {
            type: "search",
            placeholder: "搜索" + s.item + "…",
            value: q,
            "aria-label": "搜索" + s.item,
            oninput: (e) => {
              q = e.target.value;
              draw();
            },
          }),
        ),
      );
    if (o.filter) {
      if (hasBudget) {
        const periods = [
          ...new Set([day().slice(0, 7), ...rows.map((r) => r.date?.slice(0, 7)).filter(Boolean)]),
        ]
          .sort()
          .reverse();
        toolbar.append(
          select([["all", "全部月份"], ...periods], ledgerPeriod, "月份", (v) => {
            ledgerPeriod = v;
            draw();
          }),
        );
      }
      for (const f of fields) {
        let choices = f.options;
        // An imported text column stays freely editable. Its current distinct
        // values are filter choices, never a restriction on future input.
        if (f.type !== "select") {
          const owner = trackTasks && f.key === "owner";
          const imported =
            s.initialData === "imported" &&
            /状态|分类|类型|类别|地区|城市|部门|分组|优先级|status|category|group/i.test(f.label);
          if (f.type !== "text" || f.key === "title" || (!owner && !imported)) continue;
          choices = [...new Set(rows.map((r) => r[f.key]).filter(Boolean))];
          if (!choices.length || choices.length > (owner ? 80 : 16)) {
            delete filter[f.key];
            continue;
          }
          if (!choices.includes(filter[f.key])) delete filter[f.key];
        }
        toolbar.append(
          select([["", "全部" + f.label], ...choices], filter[f.key] || "", f.label + "筛选", (v) => {
            filter[f.key] = v;
            draw();
          }),
        );
      }
      if (dateField && !hasBudget && !o.calendar) {
        const dates = [...new Set(rows.map((r) => r[dateField.key]).filter(Boolean))].sort();
        const ranges = [
          ["", "全部日期"],
          [day(), "今天"],
          [day(1), "明天"],
          ["week", "未来 7 天"],
        ];
        if (isCheck || status) ranges.push(["late", "已逾期"]);
        ranges.push(["none", "无日期"], ...dates.filter((d) => d !== day() && d !== day(1)));
        toolbar.append(
          select(
            ranges,
            dateRange,
            dateField.label + "筛选",
            (v) => {
              dateRange = v;
              draw();
            },
            { class: "date-filter" },
          ),
        );
      }
      const sort = [
        ["", "默认排序"],
        ["az", "按名称"],
      ];
      if (fields.some((f) => f.key === "priority")) sort.push(["priority", "优先级从高到低"]);
      if (dateField) sort.push(["date", "按" + dateField.label]);
      if (amountField) sort.push(["amount", amountField.label + "从高到低"]);
      if (isCheck) sort.push(["open", "未完成在前"]);
      toolbar.append(
        select(sort, order, "排序", (v) => {
          order = v;
          draw();
        }),
      );
    }
    if (status && s.view === "board")
      toolbar.append(
        btn(
          "重置筛选",
          () => {
            q = taskStatus = selectedDate = dateRange = order = "";
            filter = {};
            favorites = false;
            makeToolbar();
            draw();
          },
          "text-btn",
        ),
      );
    if (o.favorites)
      toolbar.append(
        tool(
          "star",
          "只看收藏",
          () => {
            favorites = !favorites;
            makeToolbar();
            draw();
          },
          favorites,
        ),
      );
  }
  function downloadCSV() {
    const escape = (value) => {
      let text = String(value ?? "");
      if (/^\s*[=+@\-\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    const header = fields.map((f) => f.label),
      data = getFiltered().map((r) => fields.map((f) => r[f.key]));
    if (isCheck) {
      header.push("已完成");
      getFiltered().forEach((r, i) => data[i].push(done(r) ? "是" : "否"));
    }
    if (kind === "habit") {
      header.push("打卡日期");
      getFiltered().forEach((r, i) => data[i].push(r.checks?.join(" ") || ""));
    }
    saveFile(
      "\uFEFF" + [header, ...data].map((r) => r.map(escape).join(",")).join("\r\n"),
      "text/csv;charset=utf-8",
      s.title + ".csv",
    );
  }
  function stat(label, value, sub = "", type = "") {
    return box(
      "stat panel " + type,
      txt(label, "muted small"),
      el("strong", {}, String(value)),
      sub && txt(sub, "muted small"),
    );
  }
  function amountSummary(a) {
    const total = (field) => a.reduce((sum, r) => sum + dataNum(r, field), 0);
    const n = a.length,
      num = a.filter(done).length;
    const ratio = Math.round(n ? (num / n) * 100 : 0);
    const stats = box("stats");
    if (hasBudget) {
      const outgoing = a
        .filter((r) => r.flow !== "收入")
        .reduce((sum, r) => sum + dataNum(r, "amount"), 0);
      const income = total("amount") - outgoing;
      const monthKey = ledgerPeriod === "all" ? day().slice(0, 7) : ledgerPeriod;
      const used = rows
        .filter((r) => r.date?.startsWith(monthKey) && r.flow !== "收入")
        .reduce((sum, r) => sum + dataNum(r, "amount"), 0);
      const moneyStat = (label, v, cl) => stat(label, "¥ " + money(v), "", cl);
      stats.append(
        moneyStat("结余", income - outgoing, "featured"),
        moneyStat("总收入", income, "income"),
        moneyStat("总支出", outgoing, "expense"),
      );
      const limit = stat(
        monthKey + " 预算",
        "¥ " + money(budget),
        "已使用 ¥ " + money(used),
        used > budget ? "expense" : "",
      );
      limit.append(
        tool("edit", "设置月度预算", () =>
          dialog("月度预算", (close) => {
            const input = el("input", {
              value: budget,
              type: "number",
              min: 0,
              step: "0.01",
              required: true,
              "aria-label": "每月预算",
            });
            return el(
              "form",
              {
                class: "stack",
                onsubmit: (e) => {
                  e.preventDefault();
                  budget = Number(input.value);
                  put(key + ":budget", { base: o.budget, value: budget });
                  close();
                  draw();
                },
              },
              input,
              el("button", { class: "primary" }, "保存预算"),
            );
          }),
        ),
      );
      stats.append(limit);
    } else if (kind === "inventory") {
      stats.append(
        stat("商品种类", n),
        stat("库存总量", total("qty")),
        stat(
          "库存金额",
          "¥ " + money(a.reduce((sum, r) => sum + dataNum(r, "qty") * dataNum(r, "price"), 0)),
        ),
        stat(
          "需要补货",
          a.filter((r) => dataNum(r, "qty") <= dataNum(r, "threshold")).length,
          "",
          "expense",
        ),
      );
    } else if (kind === "fitness") {
      stats.append(
        stat("累计训练", n + " 次"),
        stat("时长", total("duration") + " 分钟"),
        stat("消耗", total("energy") + " 千卡"),
        stat("里程", total("distance").toFixed(1) + " km"),
      );
    } else if (kind === "habit") {
      stats.append(
        stat("今日打卡", num + " / " + n, "已完成 " + ratio + "%", "featured"),
        stat("最长连续", Math.max(0, ...a.map(streak)) + " 天", "当前连续打卡"),
        stat("累计打卡", a.reduce((sum, r) => sum + (r.checks?.length || 0), 0) + " 次", "全部习惯"),
      );
    } else if (isCheck) {
      stats.append(
        stat("全部任务", n),
        stat("未完成", n - num),
        stat("已完成", num),
        stat("完成率", ratio + "%", "", "featured"),
      );
    } else if (status) {
      stats.append(
        stat("全部" + s.item, n, "", "featured"),
        ...status.options.slice(0, 3).map((v) => stat(v, a.filter((r) => r.stage === v).length)),
      );
    } else {
      stats.append(stat(n < rows.length ? "筛选结果" : "全部" + s.item, n, "", "featured"));
      if (useAverage) {
        const count = a.filter(measured).length;
        stats.append(
          stat(
            "平均" + amountField.label,
            count ? Number((total(amountField.key) / count).toFixed(2)) : "—",
            count < n ? "已填写 " + count + " / " + n + " 条" : "",
          ),
        );
      } else if (amountField)
        stats.append(stat(amountField.label + "合计", Number(total(amountField.key).toFixed(2))));
      if (dateField) stats.append(stat("今天", a.filter((r) => r[dateField.key] === day()).length));
      if (groupField) stats.append(stat("分组数", new Set(a.map((r) => r[groupField.key])).size));
      if (o.favorites) stats.append(stat("收藏", a.filter((r) => r.star).length));
    }
    return stats;
  }
  function chart(a) {
    const chart = box("panel chart"),
      groups = new Map();
    for (const r of a) {
      if (hasBudget && r.flow === "收入") continue;
      if (amountField && !measured(r)) continue;
      const label = groupField
        ? r[groupField.key] || "未分类"
        : isCheck
          ? done(r)
            ? "已完成"
            : "未完成"
          : dateField
            ? r[dateField.key] || "未填写"
            : r.title;
      const group = groups.get(label) ?? { sum: 0, count: 0 };
      group.sum += amountField ? dataNum(r, amountField.key) : 1;
      group.count++;
      groups.set(label, group);
    }
    const all = [...groups]
      .map(([label, g]) => [label, useAverage ? g.sum / g.count : g.sum])
      .sort((x, y) => y[1] - x[1])
      .slice(0, 7);
    const high = Math.max(1, ...all.map((x) => Math.abs(x[1])));
    chart.append(
      box(
        "spread",
        el("h3", {}, hasBudget ? "支出分布" : (amountField?.label || s.item) + "统计"),
        txt(groupField?.label || "分布", "muted small"),
      ),
    );
    const graph = box("bar-chart");
    for (const [label, v] of all) {
      graph.append(
        box(
          "bar-col",
          txt(hasBudget ? "¥" + Number(v.toFixed(2)) : String(Number(v.toFixed(2))), "small"),
          box(
            "bar-hold",
            el("div", { class: "bar", style: { height: Math.max(3, (Math.abs(v) / high) * 100) + "%" } }),
          ),
          txt(label, "muted small"),
        ),
      );
    }
    chart.append(all.length ? graph : box("empty", "还没有可统计的数据"));
    return chart;
  }
  function calendar() {
    const y = month.getFullYear(),
      m = month.getMonth();
    const next = (d) => {
      month = new Date(y, m + d, 1);
      draw();
    };
    const panel = box(
      "panel calendar",
      box(
        "spread",
        box(
          "row",
          tool("left", "上个月", () => next(-1)),
          el("h3", {}, y + " 年 " + (m + 1) + " 月"),
          tool("right", "下个月", () => next(1)),
        ),
        btn(
          selectedDate ? "查看全部" : "今天",
          () => {
            selectedDate = selectedDate ? "" : day();
            month = currentDate();
            draw();
          },
          "text-btn",
        ),
      ),
    );
    const grid = box("days", ...Array.from("一二三四五六日", (c) => txt(c, "small muted")));
    const base = new Date(y, m, 1),
      first = (base.getDay() + 6) % 7,
      n = new Date(y, m + 1, 0).getDate();
    for (let i = 0; i < first; i++) grid.append(txt(""));
    for (let i = 1; i <= n; i++) {
      const d = dateId(new Date(y, m, i));
      const count = rows.filter((r) => r[dateField.key] === d).length;
      grid.append(
        btn(
          [String(i), count ? el("i", {}) : null],
          () => {
            selectedDate = selectedDate === d ? "" : d;
            draw();
          },
          d === selectedDate ? "primary" : d === day() ? "active" : "",
          { "aria-label": d + "，" + count + " 项" },
        ),
      );
    }
    panel.append(grid);
    return panel;
  }
  function draw() {
    report?.();
    const a = getFiltered();
    insight.replaceChildren();
    if (o.stats) insight.append(amountSummary(hasBudget || s.initialData === "imported" ? a : rows));
    if (o.chart) insight.append(chart(a));
    if (o.calendar && dateField) insight.append(calendar());
    list.replaceChildren();
    if (selectedDate)
      list.append(
        box(
          "spread section-line",
          el("h3", {}, selectedDate),
          btn(
            "清除日期",
            () => {
              selectedDate = "";
              draw();
            },
            "text-btn",
          ),
        ),
      );
    if (s.view === "board" && status) list.append(board(a));
    else if (!a.length) {
      list.append(
        box(
          "panel empty",
          icon("list", 28),
          el("h3", {}, rows.length ? "没有匹配的" + s.item : "还没有" + s.item),
          rows.length
            ? btn("清除筛选", () => {
                q = taskStatus = selectedDate = dateRange = "";
                filter = {};
                favorites = false;
                ledgerPeriod = "all";
                makeToolbar();
                draw();
              })
            : btn("添加第一条", () => edit(null), "primary"),
        ),
      );
    } else if (kind === "habit") list.append(week(a));
    else if (s.view === "table") list.append(table(a));
    else
      list.append(
        box(s.view === "cards" ? "cards" : "panel rows", ...a.map((r) => record(r, s.view === "cards"))),
      );
    if (rows.length) {
      const toClear = rows.filter((r) => r.example === true);
      const clear = toClear.length
        ? btn(
            "清除示例",
            () =>
              dialog("清除示例数据？", (close) => {
                return box(
                  "stack",
                  el(
                    "p",
                    {},
                    "移除 " + toClear.length + " 条未编辑过的示例及其状态。你添加和导入的记录会保留。",
                  ),
                  box(
                    "row end",
                    btn("取消", close),
                    btn(
                      "确认清除",
                      () => {
                        rows = rows.filter((r) => !toClear.includes(r));
                        close();
                        save();
                        toast("已清除", () => {
                          rows.push(...toClear);
                          save();
                        });
                      },
                      "danger",
                    ),
                  ),
                );
              }),
            "text-btn small",
          )
        : null;
      list.append(box("spread footer", txt("共 " + a.length + " 条", "muted small"), clear));
    }
  }
  function actions(r) {
    return box(
      "row actions",
      o.favorites &&
        tool(
          "star",
          r.star ? "取消收藏" : "收藏",
          () => {
            r.star = !r.star;
            save();
          },
          r.star,
        ),
      tool("edit", "编辑" + r.title, () => edit(r)),
      tool("trash", "删除" + r.title, () => remove(r)),
    );
  }
  function check(r) {
    const value = !!done(r);
    return btn(value ? icon("check", 15) : "", () => toggle(r), "tick" + (value ? " primary" : ""), {
      role: "checkbox",
      "aria-checked": String(value),
      "aria-label": r.title,
    });
  }
  function display(f, r) {
    const value = r[f.key];
    if (!value) return txt("—", "muted");
    if (f.type === "url")
      return btn(
        value,
        () => {
          const input = el("textarea", { readonly: true, rows: 2 }, value);
          dialog("复制网址", () => box("stack", input, el("p", {}, "选中后复制，可在新标签页中打开。")));
          input.select();
        },
        "link text-btn",
      );
    if (f.key === "amount" && hasBudget)
      return el(
        "strong",
        { class: r.flow === "收入" ? "good" : "bad" },
        (r.flow === "收入" ? "+" : "−") + "¥" + money(value),
      );
    if (f.type === "select")
      return txt(value, "pill " + (value === "紧急" || value === "优先" ? "urgent" : ""));
    if (f.key === "qty" && kind === "inventory") {
      const adj = (by) => {
        r.qty = String(Math.max(0, dataNum(r, "qty") + by));
        save();
      };
      return box(
        "row",
        btn("−", () => adj(-1), "tool", { "aria-label": "减少库存" }),
        txt(value, dataNum(r, "qty") <= dataNum(r, "threshold") ? "bad" : ""),
        btn("+", () => adj(1), "tool", { "aria-label": "增加库存" }),
      );
    }
    return txt(value, f.type === "date" && value < day() && isCheck && !done(r) ? "bad" : "");
  }
  function record(r, asCard = false) {
    const detail = box("row wrap details");
    for (const f of fields.slice(1)) {
      if (
        !r[f.key] ||
        (f.key === "amount" && hasBudget) ||
        (f.key === "flow" && hasBudget) ||
        (s.view === "board" && f.key === "stage")
      )
        continue;
      detail.append(
        box(
          "value " + (f.type === "textarea" ? "excerpt" : ""),
          !["select", "textarea", "date", "time", "url"].includes(f.type) && txt(f.label + " ", "muted"),
          display(f, r),
        ),
      );
    }
    const titleBtn = btn(r.title, () => edit(r), "row-title" + (isCheck && done(r) ? " done" : ""));
    const copy = box("copy", titleBtn, detail);
    const thumb =
      kind === "reading" ? box("book-cover", txt(r.title), txt(r.author || "", "small")) : null;
    const row = box(
      asCard ? "panel item-card" : "item",
      thumb,
      isCheck && check(r),
      copy,
      hasBudget && display({ key: "amount" }, r),
      actions(r),
    );
    if (kind === "reading")
      row.style.setProperty("--spine", ["#43726e", "#965336", "#3a548a", "#766494"][rows.indexOf(r) % 4]);
    return row;
  }
  function table(a) {
    const table = el(
      "table",
      {},
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          isCheck && el("th", {}, "完成"),
          ...fields.map((f) => el("th", {}, f.label)),
          el("th", {}, "操作"),
        ),
      ),
    );
    const body = el("tbody");
    for (const r of a)
      body.append(
        el(
          "tr",
          {},
          isCheck && el("td", {}, check(r)),
          ...fields.map((f) => el("td", {}, display(f, r))),
          el("td", {}, actions(r)),
        ),
      );
    table.append(body);
    return box("panel table", table);
  }
  function board(a) {
    const board = box("board");
    const stages = status.options;
    if (filter.stage) board.classList.add("one-stage");
    for (const stage of stages) {
      if (filter.stage && stage !== filter.stage) continue;
      const group = a.filter((r) => (stages.includes(r.stage) ? r.stage : stages[0]) === stage);
      const column = box(
        "column",
        box(
          "spread",
          box("row", el("i", {}), el("h3", {}, stage), txt(group.length, "muted small")),
          tool("plus", "添加到" + stage, () => edit(null, { stage })),
        ),
      );
      column.ondragover = (e) => {
        e.preventDefault();
        column.classList.add("over");
      };
      column.ondragleave = () => column.classList.remove("over");
      column.ondrop = (e) => {
        e.preventDefault();
        const r = rows.find((r) => r.id === e.dataTransfer.getData("text/plain"));
        if (r) {
          r.stage = stage;
          save();
        }
      };
      for (const r of group) {
        const card = record(r, true);
        card.draggable = true;
        card.ondragstart = (e) => e.dataTransfer.setData("text/plain", r.id);
        card.append(
          select(stages, stage, "移动" + r.title, (v) => {
            r.stage = v;
            save();
          }),
        );
        column.append(card);
      }
      if (!group.length) column.append(btn("添加" + s.item, () => edit(null, { stage }), "blank-card"));
      board.append(column);
    }
    return board;
  }
  function week(a) {
    const base = (-(currentDate().getDay() + 6) % 7) + weekOffset * 7;
    const dates = Array.from({ length: 7 }, (_, i) => day(base + i));
    const title = box(
      "spread",
      el("h3", {}, weekOffset === 0 ? "本周习惯" : dates[0] + " 起"),
      box(
        "row",
        tool("left", "上一周", () => {
          weekOffset--;
          draw();
        }),
        btn(
          "本周",
          () => {
            weekOffset = 0;
            draw();
          },
          "text-btn",
        ),
        tool("right", "下一周", () => {
          if (weekOffset < 0) weekOffset++;
          draw();
        }),
      ),
    );
    const grid = box(
      "week-grid",
      txt("习惯", "muted small"),
      ...dates.map((d, i) =>
        box(
          "day-name" + (d === day() ? " accent" : ""),
          txt("一二三四五六日"[i]),
          txt(+d.slice(-2), "small"),
        ),
      ),
      txt(""),
    );
    for (const r of a) {
      grid.append(
        box(
          "copy",
          btn(r.title, () => edit(r), "row-title"),
          txt((r.goal ? r.goal + " · " : "") + "连续 " + streak(r) + " 天", "small muted"),
        ),
      );
      for (const d of dates) {
        const on = r.checks?.includes(d);
        grid.append(
          btn(on ? icon("check") : "", () => markDay(r, d), "day-check" + (on ? " primary" : ""), {
            disabled: d > day(),
            "aria-label": r.title + " " + d,
            "aria-pressed": String(!!on),
          }),
        );
      }
      grid.append(actions(r));
    }
    return box("panel week", title, box("scroll", grid));
  }
  makeToolbar();
  draw();
};
