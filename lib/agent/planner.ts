import {
  blueprintSchema,
  type Blueprint,
  type ImportedData,
  type Kind,
  type Scores,
  type Section,
  type StyleChoice,
} from "../domain/blueprint";
import { catalog, field, makeSection } from "./catalog";
import { editOfflineScene } from "./localScene";
import { scenePreset, wantsScene } from "./scene";
import { extractTitle, stylePlan } from "./style";
import { companions, mentions, omitPageNames, rankIntents, route, teamWorkflow } from "./router";
import {
  appendColumn,
  customizeFields,
  fromSheet,
  namedRows,
  requestedColumns,
  splitList,
} from "./fields";

const featureWords = {
  stats: /概览|统计|数据概况|汇总|总数|完成率|仪表[盘板]|dashboard|summary|stats/i,
  search: /搜索|查找|查询|search/i,
  filter: /筛选|过滤|filter/i,
  export: /导出|下载表格|csv|excel|export/i,
  favorites: /收藏|标星|加星|置顶|favorite|star\b/i,
  calendar: /日历|月历|日程表|calendar/i,
  chart: /图表|柱状|条形图|饼图|趋势|折线|可视化|分[类组]统计|chart|graph/i,
  compact: /紧凑|密集|compact/i,
};
const featureLabels = {
  stats: "统计概览",
  weekly: "本周周报",
  search: "搜索",
  filter: "筛选",
  export: "CSV 导出",
  favorites: "收藏",
  calendar: "日历",
  chart: "图表",
  compact: "紧凑布局",
};
const removeIntent =
  /(?:移除|删除|去掉|关闭|取消|隐藏|不要|不需要|去除|删掉|remove |without |hide )[^，。；,;]{0,7}$/i;

function cleanName(s: string) {
  return s
    .trim()
    .replace(
      /^(?:我想要?|给我|请|帮我|可以|能否|麻烦|想|做|设计|制作|开发|搭建|创建|生成|有个|一[个款套]|简[单洁]的?|用来|方便|能|可|用于|关于|管理|记录|好看[点的]?|小型|适合|为|给|一个可以|一份|的)+/,
      "",
    )
    .replace(
      /(?:的)?(?:手机|网页|应用程序|小程序|[Aa][Pp][Pp]|应用|工具|系统|页面|网站|管理器|管理平台|平台|管理|表格|登记表|的)?$/,
      "",
    )
    .slice(0, 24);
}
function genericName(text: string) {
  const label = cleanName(text.split(/[,，：:；;。\n]|要有|包含|包括|能够|可以|支持|字段|带有/)[0]);
  if (!label || /^(简单|好看|测试|test|hello|你好)$/i.test(label)) return "数据手册";
  return label.replace(/^表格管理/, "");
}

function numberIn(text: string, pattern: RegExp, max: number) {
  const n = Number(text.match(pattern)?.[1]);
  return n > 0 && n <= max ? n : undefined;
}
function setFeatures(s: Section, text: string) {
  const { options: o } = s;
  if (s.kind === "kanban" || s.kind === "tasks") {
    const weekly = /周报|本周汇总|周总结|weekly report/i.exec(text);
    if (weekly) o.weekly = !removeIntent.test(text.slice(0, weekly.index));
  }
  if (s.kind === "ledger") {
    const match = text.match(
      /预算\s*(?:设为|为|是|改为|改到|设成|设置为|设置成|改成|调整为|调整到|[：:])?\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?!\d|,\d|\.\d|万|千)/,
    );
    if (match) {
      const amount = Number(match[1].replaceAll(",", "") + (match[2] ?? ""));
      if (amount <= 1e9) o.budget = amount;
    }
  }
  if (s.kind === "focus") {
    const focusText = text
      .replace(/(?:短|长)?(?:休息|间隔|break)[^\d，。；,;]{0,8}\d+\s*(?:分钟|min)?/gi, "")
      .replace(/\d+\s*分钟休息/g, "");
    if (focusText)
      o.minutes =
        numberIn(
          focusText,
          /(?:专注|工作|倒计时|番茄[^，。]{0,3}?)?(?:时间|时长)?(?:改成|改到|改为|为|是|设为|设置为)?\s*(\d{1,3})\s*(?:分钟|min)/i,
          180,
        ) ?? o.minutes;
    o.rest =
      numberIn(text, /(?:休息|间隔|break)[^\d]{0,8}(\d{1,2})/i, 60) ??
      numberIn(text, /(\d{1,2})\s*分钟休息/, 60) ??
      o.rest;
  }
  if (/夜景|湖泊|傍晚|日落|晚霞|暮色|深山|雪山|星空/.test(text)) o.art = "dusk";
  if (/草地|夏天|插[画绘]|手绘|漫画|灯塔|海岸插画/.test(text)) o.art = "coast";
  if (/沙滩|海洋|大海|帆船|海岛|海景|地中海/.test(text)) o.art = "atlas";
  if (/面包|可颂|牛角包|烘焙/.test(text)) o.art = "bake";
  if (s.kind === "scene3d") return;
  if (s.view === "special") return;
  for (const [key, re] of Object.entries(featureWords)) {
    const m = re.exec(text);
    if (!m) continue;
    const enable = !removeIntent.test(text.slice(0, m.index));
    o[key as keyof typeof featureWords] = enable;
    if (enable && key === "calendar" && !s.fields.some((f) => f.type === "date"))
      appendColumn(s, "日期", "date");
    if (enable && key === "filter" && !s.fields.some((f) => f.type === "select"))
      appendColumn(s, "分类", "select", ["工作", "生活", "其他"]);
  }
  if (/看板|kanban|分栏|拖拽卡片/i.test(text) && !/取消看板|不要看板/.test(text)) {
    s.view = "board";
    const existing = s.fields.find((f) => f.key === "stage");
    if (!existing)
      s.fields.splice(1, 0, field("stage", "状态", "select", ["待开始", "进行中", "已完成"]));
    else if (existing.type !== "select") {
      existing.type = "select";
      existing.options = ["待开始", "进行中", "已完成"];
    }
  }
  if (/卡片式|卡片(视图|模式|布局|展示)|网格|card layout|grid/i.test(text)) s.view = "cards";
  if (/表格(布局|视图|形式|显示|展示|模式)|改成表格|改为表格|table view/i.test(text)) s.view = "table";
  if (/列表(视图|形式|布局|模式)|改成列表|改为列表|list view/i.test(text)) s.view = "list";
}

const themeShop = [
  {
    re: /咖啡|奶茶|茶饮|cafe|coffee/i,
    name: "巷口咖啡",
    description: "今天，想喝点什么？",
    products: ["美式", "拿铁", "燕麦澳白", "冷萃", "抹茶拿铁", "红茶"],
    groups: ["咖啡", "茶饮"],
  },
  {
    re: /服装|衣服|衣物|服饰|穿搭|t恤/i,
    name: "日常衣橱",
    description: "挑选适合你的日常穿搭。",
    products: ["经典白衬衫", "休闲裤", "柔软针织衫", "牛仔外套"],
    groups: ["上装", "下装"],
  },
  {
    re: /水果|果蔬/i,
    name: "新鲜果篮",
    description: "挑选今天的新鲜水果。",
    products: ["苹果", "香蕉", "草莓", "蓝莓"],
    groups: ["鲜果", "浆果"],
  },
];
function personalize(s: Section, prompt: string) {
  if (s.kind === "shop") {
    const shop = themeShop.find((t) => t.re.test(prompt));
    const products = splitList(
      prompt.match(
        /(?:商品(?:有|包括|是|为|[：:])|卖|菜单(?:包括|有|是|[：:]))([^。\n，；;]{1,100})/,
      )?.[1] ?? "",
    );
    if (shop || products.length > 1) {
      s.title = shop?.name ?? "小小商店";
      s.subtitle = shop?.description ?? "选一件喜欢的带回家。";
      const categories = shop?.groups ?? ["精选", "新品"];
      s.fields[2].options = categories;
      s.rows = (products.length > 1 ? products : shop!.products).map((item, i) => ({
        title: item.replace(/[:：¥￥\s]*\d+(?:\.\d+)?元?$/, ""),
        price: item.match(/(\d+(?:\.\d+)?)元?$/)?.[1] ?? String((i + 3) * 6),
        category: categories[i % categories.length],
        body: "",
      }));
      s.options.art = "coast";
    }
  }
  if (s.kind === "gallery" && /简历|设计师|个人主页|个人网站/.test(prompt) && !/摄影/.test(prompt)) {
    s.title =
      prompt.match(/([\u4e00-\u9fa5a-zA-Z·]{2,12})的个人/)?.[1]?.replace(/^.*?(?:一个|给|为)/, "") ||
      "我的作品集";
    s.subtitle = "你好，这里是我的创作空间。";
    s.rows = [
      { title: "海岸来信", body: "旅行视觉与品牌设计", category: "设计" },
      { title: "暮色之间", body: "关于时间与光的影像实验", category: "摄影" },
      { title: "吹过原野的风", body: "夏日插画系列", category: "插画" },
    ];
  }
  if (s.kind === "landing") {
    const product = cleanName(
      prompt.split(/(?:的)?(?:品牌|产品|公司|宣传|官网|网站|落地页|首页|介绍页|，|,)/)[0],
    );
    if (product && product.length < 16) {
      s.title = product;
      s.subtitle = "认识" + product + "，探索我们的产品与服务。";
    }
  }
  if (s.kind === "travel") {
    const city = prompt.match(
      /(?:去|到|关于|前往|一个)([\u4e00-\u9fa5]{2,5}?)(?:的|玩|旅行|旅游|行程|\d|[一二三四五六七八]日)/,
    )?.[1];
    if (city) {
      s.title = city + "旅行计划";
      s.rows = s.rows.map((r) => ({ ...r, city }));
    }
  }
  if (s.kind === "generic") {
    s.title = genericName(prompt);
    if (s.title === "数据手册") return;
    const medical = /疫苗|接种/.test(prompt);
    if (medical)
      s.fields = [
        field("title", "疫苗名称"),
        field("date", "接种日期", "date"),
        field("next", "下次日期", "date"),
        field("memo", "备注", "textarea"),
      ];
    if (/电影|观影|影片/.test(prompt)) {
      s.title = "我的片单";
      s.item = "电影";
      s.view = "cards";
      s.fields = [
        field("title", "电影名称"),
        field("director", "导演"),
        field("stage", "状态", "select", ["想看", "已看"]),
        field("rating", "评分", "number"),
        field("memo", "影评", "textarea"),
      ];
    }
  }
  if (s.kind === "picker" && !/吃|食物|美食|午餐|晚饭/.test(prompt)) {
    s.title = "幸运转盘";
    s.rows = namedRows(["选项 A", "选项 B", "选项 C", "选项 D"]);
  }
  if (s.kind === "quiz" && /数学|口算|算术|加减/.test(prompt)) {
    s.title = "口算练习";
    s.rows = Array.from({ length: 8 }, (_, i) => ({
      title: i + 3 + " + " + (i * 2 + 1) + " = ?",
      answer: String(i * 3 + 4),
      wrong: [i * 3 + 2, i * 3 + 7, i * 3 + 5].join("、"),
    }));
  }
}

function sampleData(s: Section, text: string) {
  if (
    /不要(?:任何)?(?:示例|样例|初始|默认|模拟)数据|从空白|初始为空|空白(?:数据|清单|列表)|不带(?:示例|默认)数据|no (?:sample|demo) data/i.test(
      text,
    )
  )
    s.rows = [];
  if (!["tasks", "kanban", "habit", "picker", "reading"].includes(s.kind)) return;
  const m = text.match(
    /(?:初始(?:任务|数据|习惯)?|选项|任务|习惯(?:打卡)?|每天|书单|内容|清单|候选|打卡|比如|包含|包括)(?:有|是|为|包括|包含|分别为|分别是|设置为|改成|改为|[：:])?\s*([^，。；\n]{1,90}[、|/][^，。；\n]{1,90})/,
  );
  if (m) {
    const values = splitList(m[1].replace(/(?:的习惯|的清单|的任务|这几项|三个习惯|并.*|等)$/, ""));
    if (values.length > 1 && !/字段|优先级|日期|状态|筛选|搜索|编辑|删除|添加|统计/.test(m[1])) {
      s.rows = namedRows(values);
      s.initialData = "specified";
    }
  } else if (s.kind === "habit" && /喝水/.test(text)) {
    s.rows = [{ title: "喝水", goal: "每天 8 杯", category: "健康" }];
  }
}

function customized(kind: Kind, text: string, id: string = kind) {
  const s = makeSection(kind, id);
  if (kind === "scene3d") {
    scenePreset(s, text);
    return s;
  }
  personalize(s, text);
  customizeFields(s, text, false);
  setFeatures(s, text);
  const request = text.split("\n\n以确认后的方案为准\n")[0];
  sampleData(s, request);
  if ((kind === "tasks" || kind === "kanban") && teamWorkflow(request)) {
    if (
      !s.initialData &&
      !/(?:附|带|给|放|含|用|有|加入|需要|生成).{0,6}(?:示例|样例|模拟数据)/.test(request)
    )
      s.rows = [];
    if (s.options.weekly) s.title = "团队周报与任务";
    s.subtitle = "集中查看任务进度和本周协作重点。";
  }
  return s;
}

export type PlanResult = { plan: Blueprint; summary: string; notes: string[] };
export type PlanInput = {
  prompt: string;
  style: StyleChoice;
  scores: Scores;
  previous?: Blueprint;
  sheet?: ImportedData;
};

export function planApp({ prompt, style, scores, previous, sheet }: PlanInput): PlanResult {
  const notes: string[] = [];
  const title = extractTitle(prompt);
  // An expanded brief may mention other applications in examples. Keep the
  // original intent for routing while applying the selected controls below.
  const request = prompt.split("\n\n以确认后的方案为准\n")[0];
  const baseText =
    request.split(/[，,。；;]?\s*(?:字段|表头|列名|每条记录|自定义字段|columns?:|fields?:)/i)[0] ||
    request;
  const forceGeneric = !!sheet || /疫苗|接种|电影清单|观影|电影列表|片单/.test(baseText);
  const predicted = route(baseText, scores);
  const intent = forceGeneric
    ? "generic"
    : wantsScene(request)
      ? "scene3d"
      : predicted === "scene3d" &&
          /游戏|跑酷|赛车|(?:不要|不需要)\s*(?:3d|三维)|打印报价|数据可视化|柱状图/i.test(request)
        ? "generic"
        : predicted;
  const replacement = baseText.match(/(?:替换成|改成一个|换成一个)([^，。；;\n]+)/)?.[1];
  const reset =
    !previous ||
    !!sheet ||
    /(?:重新(?:帮我)?做|改做|重做一个|重新生成一个|start over)/i.test(prompt) ||
    (!!replacement &&
      mentions(replacement, intent) &&
      !/(布局|视图|模式|风格|主题|样式|字段|颜色|展示)$/.test(replacement) &&
      !(
        intent === "kanban" &&
        previous.sections[0].view !== "special" &&
        !/项目管理|项目看板|新应用/.test(replacement)
      ));
  let plan: Blueprint;
  if (reset) {
    const primary = customized(intent, prompt);
    if (sheet) {
      fromSheet(primary, sheet);
      primary.title =
        title ||
        sheet.filename
          .replace(/\.[^.]+$/, "")
          .trim()
          .slice(0, 40) ||
        "数据手册";
      primary.subtitle = "已导入 " + sheet.rows.length + " 条记录，可继续编辑和查询。";
      notes.push("表格已写入初始数据，导出 HTML 时会包含这些内容。");
    }
    const extra =
      sheet || intent === "generic" || intent === "scene3d"
        ? []
        : companions(
            baseText.replace(/(?:包含|包括|例如|初始|比如|选项)[^，。；\n]*、[^，。；\n]*/g, ""),
            intent,
          );
    if (title) primary.title = title;
    plan = {
      schema: 1,
      name: primary.title,
      look: catalog[intent].look ?? "clean",
      accent: catalog[intent].accent,
      sections: [primary, ...extra.map((k) => customized(k, prompt))],
    };
    if (intent === "generic" && !sheet && requestedColumns(prompt).length === 0) {
      notes.push("已按通用记录工具生成。可以继续指定字段，或用大模型生成更自由的交互。");
    }
  } else {
    plan = structuredClone(previous);
    const pageRequest = prompt.replace(
      /(?:添加|新增|增加|加入|加上|加|删除|移除|去掉|删掉|不需要|不要)(?:一个|一列|一项|个)?[^，,。；;\n]{1,18}?(?:字段|输入框|这一列)/g,
      "",
    );
    const hits = rankIntents(pageRequest, scores).filter((x) => x.explicit && x.kind !== "generic");
    const toRemove = hits
      .filter((x) => removeIntent.test(pageRequest.slice(0, x.position)))
      .map((x) => x.kind);
    const removePages = plan.sections.filter((s) => toRemove.includes(s.kind));
    if (removePages.length && removePages.length < plan.sections.length) {
      plan.sections = plan.sections.filter((s) => !toRemove.includes(s.kind));
      if (removePages.some((s) => s.title === plan.name)) plan.name = plan.sections[0].title;
    }
    const target = plan.sections.find((s) => hits.some((x) => x.kind === s.kind)) ?? plan.sections[0];
    const extensions = hits.filter(
      (x) =>
        !plan.sections.some((s) => s.kind === x.kind) &&
        !toRemove.includes(x.kind) &&
        /加|带|附|支持|再|增加|新增|集成|结合|同时|加入|add|with/i.test(prompt) &&
        (!["kanban", "calendar", "journal"].includes(x.kind) ||
          target.view === "special" ||
          /独立|页面|模块|页签|单独|再加一个|加一个笔记/.test(prompt)),
    );
    const add = extensions.slice(0, 6 - plan.sections.length).map((x) => customized(x.kind, prompt));
    plan.sections.push(...add);
    // Page changes and updates to the current page can share one request.
    // An independent board/calendar must not change the current view.
    const editText = omitPageNames(
      prompt,
      [...add, ...removePages].map((s) => s.kind),
    );
    customizeFields(target, editText, true);
    setFeatures(target, editText);
    if (/(示例数据|默认数据|选项|初始数据|任务包括|习惯包括)/.test(editText))
      sampleData(target, editText);
    if (title && !/字段|列名|按钮|选项/.test(prompt)) {
      plan.name = title;
      plan.sections[0].title = title;
    }
    const subtitle = prompt.match(
      /(?:副标题|简介|描述|文案)(?:改成|改为|换成|为|是|[：:])\s*[「“"]?([^」”"\n]{1,150})/,
    );
    if (subtitle) target.subtitle = subtitle[1];
  }
  const sceneEdit =
    plan.sections[0].kind === "scene3d" ? editOfflineScene(plan.sections[0], prompt, reset) : undefined;
  stylePlan(plan, sceneEdit?.controls ?? prompt, style);
  const result = blueprintSchema.parse(plan);
  const primary = result.sections[0];
  const actions: string[] = sceneEdit?.changes ?? [];
  if (previous && !reset) {
    if (plan.accent !== previous.accent) actions.push("更新主题色");
    if (plan.look !== previous.look) actions.push("切换视觉风格");
    if (plan.name !== previous.name) actions.push("更名为「" + plan.name + "」");
    for (const s of plan.sections) {
      const old = previous.sections.find((p) => p.id === s.id);
      if (!old) {
        actions.push("加入「" + s.title + "」页面");
        continue;
      }
      if (s.view !== old.view) actions.push("调整布局");
      if (old.subtitle !== s.subtitle) actions.push("修改简介");
      for (const k of Object.keys(featureLabels) as (keyof typeof featureLabels)[]) {
        if (s.options[k] !== old.options[k])
          actions.push((s.options[k] ? "开启" : "关闭") + featureLabels[k]);
      }
      const beforeFields = actions.length;
      for (const f of s.fields) {
        const prior = old.fields.find((x) => x.key === f.key);
        if (!prior) actions.push("添加「" + f.label + "」字段");
        else if (prior.label !== f.label)
          actions.push("将「" + prior.label + "」改名为「" + f.label + "」");
      }
      for (const f of old.fields)
        if (!s.fields.some((x) => x.key === f.key)) actions.push("移除「" + f.label + "」字段");
      if (beforeFields === actions.length && JSON.stringify(s.fields) !== JSON.stringify(old.fields))
        actions.push("更新表单字段");
      if (s.options.minutes !== old.options.minutes || s.options.rest !== old.options.rest)
        actions.push("调整为专注 " + s.options.minutes + " 分钟，休息 " + s.options.rest + " 分钟");
      if (s.options.budget !== old.options.budget) actions.push("设置预算为 " + s.options.budget + " 元");
      if (s.options.art !== old.options.art) actions.push("更换背景");
    }
    for (const old of previous.sections) {
      if (!plan.sections.some((s) => s.id === old.id)) actions.push("移除「" + old.title + "」页面");
    }
    if (JSON.stringify(result) === JSON.stringify(blueprintSchema.parse(previous))) {
      if (sceneEdit)
        throw Error(
          "这次没有识别到模型变化。试试指定部件改颜色或材质、添加几何体，复杂造型请用智能模式。",
        );
      throw new Error(
        "这次没有识别出可执行的修改。试试「改成深色模式」「加一个番茄钟页面」，或切到大模型继续。",
      );
    }
  }
  if (
    /实时天气|发送短信|接入支付|微信支付|发邮件|实时联网|多人协作|真[实正]下单|在线支付|云同步|登录注册|推送通知|后台提醒/.test(
      prompt,
    )
  )
    notes.push("本地版本不连接外部服务，未启用登录、真实支付、推送或多人同步。");
  const more =
    result.sections.length > 1 ? "，包含 " + result.sections.map((s) => s.title).join("、") : "";
  const hints =
    primary.view === "special"
      ? primary.subtitle
      : "可以添加、编辑和删除" + primary.item + "，数据保存在本机。";
  const summary =
    previous && !reset
      ? (actions.join("，") || "更新应用配置") + "。"
      : "已生成「" + result.name + "」" + more + "。" + hints;
  return { plan: result, summary, notes };
}
