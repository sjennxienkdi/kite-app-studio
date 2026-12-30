const showArt = (node, art) => {
  node.style.backgroundImage = 'url("' + ART[art] + '")';
};

pages.gallery = (s, main) => {
  main.classList.add("special");
  const stateKey = "gallery:" + s.id;
  let { slide = 0, favorites = [] } = get(stateKey, {});
  const photos = s.rows.length ? s.rows : [{ title: s.title, body: s.subtitle, place: "" }];
  const art = [s.options.art, ...["atlas", "dusk", "coast"].filter((x) => x !== s.options.art)];
  const save = () => put(stateKey, { slide, favorites });
  function show(i) {
    slide = (i + photos.length) % photos.length;
    save();
    const r = photos[slide],
      liked = favorites.includes(slide);
    const like = () => {
      favorites = liked ? favorites.filter((x) => x !== slide) : [...favorites, slide];
      show(slide);
      toast(liked ? "已取消收藏" : "已收藏");
    };
    const library = () =>
      dialog("作品目录", (close) => {
        const list = box("stack");
        photos.forEach((record, j) => {
          const cover = box("mini-cover");
          showArt(cover, art[j % art.length]);
          list.append(
            btn(
              [
                cover,
                box(
                  "start",
                  el("strong", {}, record.title),
                  el("p", { class: "small" }, record.place || record.category || "作品"),
                ),
                favorites.includes(j) && icon("star"),
              ],
              () => {
                close();
                show(j);
              },
              "gallery-list",
            ),
          );
        });
        return list;
      });
    const hero = box(
      "photo-shell",
      box(
        "spread",
        el("strong", { class: "wordmark" }, s.title.toUpperCase()),
        box(
          "row",
          btn("作品集", library, "ghost"),
          btn(
            "关于",
            () =>
              dialog("关于 " + s.title, () =>
                box(
                  "stack",
                  el("p", {}, s.subtitle),
                  el(
                    "p",
                    {},
                    "本系列共 " + photos.length + " 幅作品，你已收藏 " + favorites.length + " 幅。",
                  ),
                ),
              ),
            "ghost",
          ),
          tool("star", liked ? "取消收藏" : "收藏作品", like, liked),
        ),
      ),
      box(
        "photo-copy",
        el("h1", {}, slide === 0 ? s.title + "." : r.title),
        txt(slide === 0 ? "A JOURNAL OF PLACES" : r.place || r.category, "eyebrow"),
        el("p", {}, slide === 0 ? s.subtitle : r.body),
        btn([icon("list"), "浏览作品"], library, "glass"),
      ),
      box(
        "spread",
        box(
          "row",
          tool("left", "上一张", () => show(slide - 1)),
          tool("right", "下一张", () => show(slide + 1)),
          txt(r.title, "small"),
        ),
        txt(
          String(slide + 1).padStart(2, "0") + "   /   " + String(photos.length).padStart(2, "0"),
          "counter",
        ),
      ),
    );
    showArt(hero, art[slide % art.length]);
    main.replaceChildren(hero);
  }
  const key = (e) => {
    if ($("dialog[open]")) return;
    if (e.key === "ArrowRight") show(slide + 1);
    if (e.key === "ArrowLeft") show(slide - 1);
  };
  document.addEventListener("keydown", key);
  show(slide);
  return () => document.removeEventListener("keydown", key);
};

pages.landing = (s, main) => {
  main.classList.add("special");
  const key = s.id + ":inquiries";
  const ask = () =>
    dialog("留下需求", (close) => {
      const name = el("input", {
        placeholder: "称呼",
        required: true,
        maxlength: 60,
        "aria-label": "称呼",
      });
      const desc = el("textarea", {
        placeholder: "想了解的内容",
        rows: 4,
        required: true,
        maxlength: 800,
        "aria-label": "需求",
      });
      return el(
        "form",
        {
          class: "stack",
          onsubmit: (e) => {
            e.preventDefault();
            put(key, [{ name: name.value, description: desc.value }, ...get(key, [])]);
            close();
            toast("已在本机保存留言");
          },
        },
        name,
        desc,
        el("p", { class: "muted small" }, "留言只保存在当前设备。"),
        el("button", { class: "primary" }, "保存留言"),
      );
    });
  const services = box(
    "service-grid",
    ...s.rows.map((r) => box("panel", icon("spark", 22), el("h2", {}, r.title), el("p", {}, r.body))),
  );
  const hero = box(
    "intro",
    el("h1", {}, s.title),
    el("p", {}, s.subtitle),
    box(
      "row",
      btn("了解更多", () => services.scrollIntoView({ behavior: "smooth" }), "primary"),
      btn("联系我们", ask),
    ),
  );
  showArt(hero, s.options.art);
  main.append(
    hero,
    services,
    box(
      "contact",
      btn(
        "我的留言",
        () =>
          dialog("我的留言", () =>
            box(
              "stack",
              ...get(key, []).map((x) =>
                box("panel", el("strong", {}, x.name), el("p", {}, x.description)),
              ),
              !get(key, []).length && el("p", {}, "暂时没有留言。"),
            ),
          ),
        "text-btn",
      ),
    ),
  );
};

pages.shop = (s, main) => {
  main.classList.add("special");
  const cartKey = s.id + ":cart",
    ordersKey = s.id + ":orders";
  let cart = get(cartKey, {}),
    filter = "";
  const orders = get(ordersKey, []);
  const quantity = (i) => Number(cart[i] || 0);
  const count = () => s.rows.reduce((n, r, i) => n + quantity(i), 0);
  const total = () => s.rows.reduce((n, r, i) => n + Number(r.price) * quantity(i), 0);
  function update(i, by) {
    cart[i] = Math.min(99, Math.max(0, quantity(i) + by));
    put(cartKey, cart);
    draw();
  }
  function cartContents() {
    dialog("购物袋", (close) => {
      const inner = box("stack");
      function renderCart() {
        inner.replaceChildren();
        if (!count()) {
          inner.append(
            box(
              "empty",
              icon("bag", 27),
              "购物袋还是空的",
              btn(
                "去挑选",
                () => {
                  close();
                  $(".products").scrollIntoView({ behavior: "smooth" });
                },
                "primary",
              ),
            ),
          );
          return;
        }
        s.rows.forEach((r, i) => {
          if (!quantity(i)) return;
          inner.append(
            box(
              "spread",
              box("", el("strong", {}, r.title), el("p", {}, "¥ " + money(r.price * quantity(i)))),
              box(
                "row",
                btn(
                  "−",
                  () => {
                    update(i, -1);
                    renderCart();
                  },
                  "",
                  { "aria-label": "减少" + r.title },
                ),
                txt(quantity(i)),
                btn(
                  "+",
                  () => {
                    update(i, 1);
                    renderCart();
                  },
                  "",
                  { "aria-label": "增加" + r.title },
                ),
              ),
            ),
          );
        });
        inner.append(
          box("spread", el("h3", {}, "合计"), el("strong", {}, "¥ " + money(total()))),
          el("p", { class: "muted small" }, "本地模拟订单，不会扣款或实际配送。"),
          btn(
            "确认模拟下单",
            () => {
              orders.unshift({
                amount: total(),
                time: Date.now(),
                items: s.rows.flatMap((r, i) => (quantity(i) ? [r.title + " × " + quantity(i)] : [])),
              });
              put(ordersKey, orders.slice(0, 50));
              cart = {};
              put(cartKey, cart);
              close();
              draw();
              toast("已保存订单，可在「订单」中查看");
            },
            "primary",
          ),
        );
      }
      renderCart();
      return inner;
    });
  }
  function history() {
    dialog("订单记录", () =>
      box(
        "stack",
        !orders.length && el("p", {}, "还没有订单。"),
        ...orders.map((x) =>
          box(
            "panel",
            box(
              "spread",
              txt(new Date(x.time).toLocaleString(), "small"),
              el("strong", {}, "¥ " + money(x.amount)),
            ),
            el("p", {}, x.items.join("、")),
          ),
        ),
      ),
    );
  }
  function draw() {
    const products = box("products");
    const menu = () => products.scrollIntoView({ behavior: "smooth", block: "start" });
    const hero = box(
      "shop-hero",
      box(
        "spread",
        el("strong", {}, s.title),
        box(
          "row",
          btn("菜单", menu, "ghost"),
          btn("订单", history, "ghost"),
          btn([icon("bag"), String(count())], cartContents, "ghost", {
            "aria-label": "购物袋 " + count() + " 件",
          }),
        ),
      ),
      box(
        "shop-slogan",
        el("h1", {}, s.options.art === "bake" ? ["Freshly", el("br", {}), "baked."] : s.title),
        el("p", {}, s.subtitle),
        btn("今日菜单", menu, "primary"),
      ),
    );
    showArt(hero, s.options.art);
    const categories = ["", ...new Set(s.rows.map((r) => r.category).filter(Boolean))];
    products.append(
      box(
        "spread",
        el("h2", {}, "今日菜单"),
        box(
          "row wrap",
          ...categories.map((k) =>
            btn(
              k || "全部",
              () => {
                filter = k;
                draw();
                setTimeout(() => $(".products")?.scrollIntoView(), 0);
              },
              filter === k ? "primary" : "text-btn",
            ),
          ),
        ),
      ),
    );
    const grid = box("product-grid");
    s.rows.forEach((r, i) => {
      if (filter && r.category !== filter) return;
      grid.append(
        box(
          "panel",
          box(
            "spread",
            txt(r.category || "精选", "pill"),
            quantity(i) > 0 && txt("已选 " + quantity(i), "muted small"),
          ),
          el("h3", {}, r.title),
          el("p", { class: "small" }, r.body || ""),
          box(
            "spread",
            el("strong", {}, "¥ " + money(r.price)),
            btn(
              [icon("plus", 15), "加入"],
              () => {
                update(i, 1);
                toast("已加入购物袋");
              },
              "primary",
              { "aria-label": "加入" + r.title },
            ),
          ),
        ),
      );
    });
    products.append(grid);
    const bar = count()
      ? box(
          "cart-bar",
          txt("已选 " + count() + " 件"),
          el("strong", {}, "¥ " + money(total())),
          btn("查看购物袋", cartContents, "primary"),
        )
      : null;
    main.replaceChildren(hero, products);
    if (bar) main.append(bar);
  }
  draw();
};
