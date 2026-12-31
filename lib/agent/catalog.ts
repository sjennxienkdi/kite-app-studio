import type { Field, Kind, Look, Section } from "../domain/blueprint";

type Recipe = {
  name: string;
  description: string;
  item: string;
  accent: string;
  look?: Look;
  view?: Section["view"];
  fields?: Field[];
  data?: string[][];
};
export const field = (
  key: string,
  label: string,
  type: Field["type"] = "text",
  options?: string[],
): Field => ({
  key,
  label,
  type,
  ...(options ? { options } : {}),
  ...(key === "title" ? { required: true } : {}),
});
const title = (label: string) => field("title", label);
const choice = (key: string, label: string, options: string[]) => field(key, label, "select", options);
const category = (...list: string[]) => choice("category", "分类", list);
const stage = (...list: string[]) => choice("stage", "状态", list);
const date = field("date", "日期", "date");
const memo = field("memo", "备注", "textarea");
const priority = choice("priority", "优先级", ["普通", "优先", "紧急"]);
const due = field("date", "截止日期", "date");

export const catalog: Record<Kind, Recipe> = {
  tasks: {
    name: "今日清单",
    description: "一件一件，完成今天的小目标。",
    item: "任务",
    accent: "#4166dc",
    fields: [title("任务名称"), category("工作", "生活", "学习", "其他"), priority, due],
    data: [
      ["整理本周项目进展", "工作", "优先", "@0"],
      ["去公园散步 30 分钟", "生活", "普通", "@0"],
      ["读完《设计心理学》第一章", "学习", "普通", "@1"],
      ["预约周末的网球场", "生活", "普通", "@2"],
    ],
  },
  kanban: {
    name: "项目看板",
    description: "从想法到交付，跟进每一项进展。",
    item: "任务",
    accent: "#635acd",
    view: "board",
    fields: [
      title("任务名称"),
      stage("待开始", "进行中", "已完成"),
      field("owner", "负责人"),
      priority,
      due,
      memo,
    ],
    data: [
      ["收集首批用户反馈", "待开始", "小雨", "普通", "@3"],
      ["设计移动端界面", "进行中", "安然", "优先", "@1"],
      ["确定产品配色", "已完成", "安然", "普通", "@-2"],
      ["整理发布清单", "待开始", "小北", "优先", "@5"],
      ["测试核心流程", "进行中", "小雨", "普通", "@2"],
    ],
  },
  ledger: {
    name: "轻记账",
    description: "每一笔收支，都有迹可循。",
    item: "账目",
    accent: "#7358d9",
    look: "soft",
    fields: [
      title("项目"),
      field("amount", "金额", "number"),
      choice("flow", "收支", ["支出", "收入"]),
      category("餐饮", "交通", "购物", "居住", "休闲", "工资", "其他"),
      date,
      memo,
    ],
    data: [
      ["午餐", "38", "支出", "餐饮", "@0"],
      ["地铁通勤", "6", "支出", "交通", "@0"],
      ["购买生活用品", "176", "支出", "购物", "@-1"],
      ["周末电影票", "85", "支出", "休闲", "@-2"],
      ["房租", "2600", "支出", "居住", "@-4"],
      ["工资", "8900", "收入", "工资", "@-5"],
      ["兼职插画", "1250", "收入", "其他", "@-3"],
    ],
  },
  habit: {
    name: "小满习惯",
    description: "每天一点点，看见自己的坚持。",
    item: "习惯",
    accent: "#198569",
    look: "soft",
    fields: [
      title("习惯名称"),
      category("健康", "运动", "学习", "生活"),
      field("goal", "每日目标"),
      memo,
    ],
    data: [
      ["晨跑", "运动", "3 公里"],
      ["阅读", "学习", "30 分钟"],
      ["喝水", "健康", "8 杯"],
      ["早睡", "健康", "23:00 前"],
    ],
  },
  journal: {
    name: "片刻笔记",
    description: "把一闪而过的灵感，留在这里。",
    item: "笔记",
    accent: "#c57031",
    look: "paper",
    view: "cards",
    fields: [
      title("标题"),
      field("body", "正文", "textarea"),
      category("随记", "灵感", "生活", "工作"),
      date,
    ],
    data: [
      ["周末去海边", "清晨去等一次日出，带上胶片机和一本诗集。", "生活", "@0"],
      ["给下个项目的灵感", "把每天的颜色做成一张年历，年底一定很好看。", "灵感", "@-1"],
      ["今天的小确幸", "楼下咖啡馆换了新豆子，意外地有一股桃子香。", "随记", "@-2"],
    ],
  },
  reading: {
    name: "我的书架",
    description: "记录读过的故事，也为下一本书留个位置。",
    item: "书籍",
    accent: "#8b573c",
    look: "paper",
    view: "cards",
    fields: [
      title("书名"),
      field("author", "作者"),
      stage("想读", "在读", "已读"),
      choice("rating", "评分", ["未评分", "5 星", "4 星", "3 星", "2 星", "1 星"]),
      field("memo", "读书笔记", "textarea"),
    ],
    data: [
      ["小王子", "圣埃克苏佩里", "在读", "未评分"],
      ["山茶文具店", "小川糸", "想读", "未评分"],
      ["人类简史", "尤瓦尔·赫拉利", "已读", "5 星"],
      ["长日将尽", "石黑一雄", "在读", "未评分"],
    ],
  },
  inventory: {
    name: "库存台账",
    description: "盘点商品，及时补足库存。",
    item: "商品",
    accent: "#18786b",
    view: "table",
    fields: [
      title("商品名称"),
      field("sku", "编号"),
      field("qty", "数量", "number"),
      field("price", "单价", "number"),
      field("threshold", "预警数量", "number"),
      memo,
    ],
    data: [
      ["手冲滤纸", "C-001", "80", "0.5", "30"],
      ["陶瓷杯", "C-002", "3", "38", "5"],
      ["咖啡豆 250g", "C-003", "26", "95", "8"],
    ],
  },
  contacts: {
    name: "客户手册",
    description: "统一整理联系方式，记住下一次跟进。",
    item: "联系人",
    accent: "#2d68c9",
    view: "table",
    fields: [
      title("姓名"),
      field("company", "公司"),
      field("tel", "联系电话", "tel"),
      field("email", "邮箱", "email"),
      stage("待联系", "跟进中", "已成交", "暂停"),
      field("date", "跟进日期", "date"),
      memo,
    ],
    data: [
      ["林晨", "微风设计", "", "chen@example.com", "待联系", "@2"],
      ["周安", "回声工作室", "", "an@example.com", "跟进中", "@0"],
      ["陈月", "蓝山影像", "", "yue@example.com", "已成交", "@-1"],
    ],
  },
  fitness: {
    name: "运动日志",
    description: "回看训练节奏，积累每一次进步。",
    item: "训练",
    accent: "#127a61",
    fields: [
      title("训练项目"),
      date,
      field("duration", "时长（分钟）", "number"),
      field("energy", "消耗（千卡）", "number"),
      field("distance", "距离（公里）", "number"),
      memo,
    ],
    data: [
      ["晨跑", "@0", "30", "225", "4"],
      ["骑行", "@-1", "52", "380", "12"],
      ["快走", "@-3", "45", "180", "3.5"],
    ],
  },
  calendar: {
    name: "日程日历",
    description: "为重要的事，留出合适的时间。",
    item: "日程",
    accent: "#3d70da",
    fields: [
      title("日程名称"),
      date,
      field("time", "开始时间", "time"),
      field("place", "地点"),
      category("工作", "私人", "学习", "其他"),
      memo,
    ],
    data: [
      ["读书分享会", "@0", "19:30", "社区图书馆", "学习"],
      ["产品周会", "@1", "09:30", "会议室 A", "工作"],
      ["和朋友吃饭", "@3", "18:00", "街角餐厅", "私人"],
    ],
  },
  travel: {
    name: "旅途手札",
    description: "计划好下一站，带着好心情出发。",
    item: "行程",
    accent: "#147d8c",
    view: "cards",
    fields: [
      title("景点或活动"),
      date,
      field("time", "时间", "time"),
      field("city", "目的地"),
      field("budget", "预算", "number"),
      memo,
    ],
    data: [
      ["逛逛老城区", "@1", "10:00", "海滨小镇", "50"],
      ["灯塔边看日落", "@1", "17:00", "海滨小镇", "0"],
      ["坐船出海", "@2", "09:00", "港口", "200"],
    ],
  },
  recipes: {
    name: "私房食谱",
    description: "收藏一日三餐的好味道。",
    item: "食谱",
    accent: "#b75d2c",
    look: "paper",
    view: "cards",
    fields: [
      title("菜名"),
      category("早餐", "午餐", "晚餐", "甜品"),
      field("ingredients", "食材", "textarea"),
      field("method", "步骤", "textarea"),
      field("duration", "耗时（分钟）", "number"),
    ],
    data: [
      ["牛油果吐司", "早餐", "吐司、牛油果、鸡蛋", "吐司烤脆，铺上牛油果泥，搭配煎蛋。", "10"],
      ["番茄意面", "午餐", "番茄、大蒜、意面", "番茄炒成酱，加入煮好的意面翻拌。", "25"],
      ["柠檬酸奶杯", "甜品", "柠檬、酸奶、燕麦", "酸奶和燕麦交替铺入杯中，撒上柠檬皮屑。", "5"],
    ],
  },
  links: {
    name: "灵感书签",
    description: "把常用的链接放进自己的收藏夹。",
    item: "书签",
    accent: "#3e63ce",
    view: "cards",
    fields: [
      title("网站名称"),
      field("url", "网址", "url"),
      category("工具", "设计", "学习", "其他"),
      memo,
    ],
    data: [
      ["MDN", "https://developer.mozilla.org/zh-CN/", "学习", "Web 开发文档"],
      ["GitHub", "https://github.com/", "工具", "寻找开源项目"],
      ["Figma", "https://www.figma.com/", "设计", "设计与协作"],
    ],
  },
  gallery: {
    name: "Wander",
    description: "山与海之间，收藏路过的光。",
    item: "作品",
    accent: "#15767b",
    view: "special",
    look: "paper",
    fields: [
      title("作品名称"),
      field("body", "作品简介", "textarea"),
      field("place", "拍摄地"),
      category("风景", "街拍", "生活"),
    ],
    data: [
      ["风停在海边", "六月的地中海，海面泛着细碎的光。", "撒丁岛", "风景"],
      ["最后一束光", "湖水很静，远处亮起一盏灯。", "山中湖", "风景"],
      ["与风同行", "穿过草地，抵达远方的灯塔。", "南海岸", "生活"],
    ],
  },
  landing: {
    name: "海岸工作室",
    description: "我们把品牌故事，变成让人记得的视觉体验。",
    item: "服务",
    accent: "#2457af",
    view: "special",
    fields: [title("主题"), field("body", "介绍", "textarea")],
    data: [
      ["品牌设计", "从标志到完整的视觉识别体系。"],
      ["数字体验", "从产品原型到响应式网站。"],
      ["内容创作", "用文字和影像讲述品牌故事。"],
    ],
  },
  shop: {
    name: "Bready.",
    description: "每日现烤，挑一份属于今天的好味道。",
    item: "商品",
    accent: "#9c481f",
    look: "paper",
    view: "special",
    fields: [
      title("商品名称"),
      field("price", "单价", "number"),
      category("面包", "甜品", "饮品"),
      field("body", "介绍", "textarea"),
    ],
    data: [
      ["黄油可颂", "18", "面包", "层层酥脆，满口黄油香。"],
      ["海盐卷", "12", "面包", "松软湿润，微咸回甘。"],
      ["巴斯克蛋糕", "26", "甜品", "细腻绵密，焦香浓郁。"],
      ["燕麦拿铁", "24", "饮品", "浓缩咖啡搭配燕麦奶。"],
    ],
  },
  focus: {
    name: "暮色专注",
    description: "一次只做一件事。",
    item: "专注",
    accent: "#7361bf",
    view: "special",
  },
  calculator: {
    name: "随手计算",
    description: "四则运算和最近的计算记录。",
    item: "计算",
    accent: "#3465dc",
    view: "special",
  },
  quiz: {
    name: "知识小考",
    description: "选出你的答案，结束后查看得分。",
    item: "题目",
    accent: "#8351c6",
    view: "special",
    fields: [title("问题"), field("answer", "正确答案"), field("wrong", "其他选项（用顿号分隔）")],
    data: [
      ["太阳系中最大的行星是？", "木星", "太阳、地球、火星"],
      ["一小时有多少秒？", "3600", "600、1800、6000"],
      ["调色时，蓝色和黄色颜料混合通常得到？", "绿色", "橙色、红色、紫色"],
      ["以下哪一种是哺乳动物？", "鲸", "鲨鱼、海龟、海马"],
    ],
  },
  flashcards: {
    name: "闪记卡片",
    description: "翻转卡片，逐个掌握。",
    item: "卡片",
    accent: "#276eac",
    view: "special",
    fields: [title("正面"), field("answer", "背面", "textarea")],
    data: [
      ["serendipity", "不期而遇的美好"],
      ["breeze", "微风"],
      ["galaxy", "星系"],
      ["inspire", "激发灵感"],
    ],
  },
  picker: {
    name: "今天吃什么",
    description: "把纠结交给转盘。",
    item: "选项",
    accent: "#d15b41",
    view: "special",
    data: [["牛肉面"], ["寿司"], ["轻食"], ["火锅"], ["披萨"], ["盖饭"]],
  },
  memory: {
    name: "记忆花园",
    description: "翻开两张相同的卡片，找出所有配对。",
    item: "卡片",
    accent: "#317f6d",
    view: "special",
  },
  scene3d: {
    name: "立体场景工作台",
    description: "搭建立方体、球体和圆柱体，拖动查看三维布局。",
    item: "对象",
    accent: "#3b6eea",
    look: "dark",
    view: "special",
    fields: [title("对象名称")],
    data: [["主立方体"], ["展示球体"], ["圆柱台座"]],
  },
  drawing: {
    name: "空白画板",
    description: "拿起画笔，自由涂鸦。",
    item: "画稿",
    accent: "#6358c5",
    view: "special",
  },
  generic: {
    name: "数据手册",
    description: "集中记录、查找和整理信息。",
    item: "记录",
    accent: "#365ed8",
    view: "table",
    fields: [title("名称"), date, stage("待处理", "进行中", "已完成"), memo],
  },
};

export function makeSection(kind: Kind, id = kind as string): Section {
  const recipe = catalog[kind],
    fields = recipe.fields ?? [title("名称")];
  const special = recipe.view === "special";
  return {
    kind,
    id,
    title: recipe.name,
    subtitle: recipe.description,
    item: recipe.item,
    fields: structuredClone(fields),
    view: recipe.view ?? "list",
    rows: (recipe.data ?? []).map((row) => Object.fromEntries(row.map((v, i) => [fields[i].key, v]))),
    options: {
      stats: !special && !["journal", "recipes", "links"].includes(kind),
      search: !special,
      filter: !special,
      export: false,
      favorites: ["reading", "journal", "recipes", "links"].includes(kind),
      calendar: kind === "calendar",
      chart: kind === "ledger",
      minutes: 25,
      rest: 5,
      budget: 5000,
      art: kind === "focus" ? "dusk" : kind === "shop" ? "bake" : kind === "landing" ? "coast" : "atlas",
      compact: false,
    },
  };
}
