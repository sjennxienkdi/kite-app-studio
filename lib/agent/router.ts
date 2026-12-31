import { kinds, type Kind, type Scores } from "../domain/blueprint";
import corpus from "./intents.json";

// Explicit constraints can complement short or ambiguous semantic matches.
// A "calendar view" or a "kanban view" can also be a feature of another tool.
const signals: Record<Kind, RegExp> = {
  tasks: /待办|代办|购物清单|打勾|任务清单|任务列表|任务管理|事项清单|to[- ]?dos?\b|task list|checklist/i,
  kanban: /看板|项目管理|项目进[度展]|团队协作|团队周报|任务追踪|kanban|trello|project management/i,
  ledger:
    /记[账帐]|账本|账单|收支|收入.{0,6}支出|个人财务|预算管理|开[销支]|消费记录|budget tracker|expense|finance|money manager/i,
  habit: /习惯|打卡|每天签到|habit|daily streak/i,
  journal: /笔记(?!本电脑)|日记|随笔|备忘录|便[签笺]|心情记录|博客|note[s ]|notepad|journal|diary|blog/i,
  reading:
    /书架|书单|读书|图书|书籍|阅读(记录|进度|管理|清单)|book(shelf| tracker| list| manager)|reading list/i,
  inventory: /库存|进销存|仓库|入库|出库|inventory|stock management/i,
  contacts: /联系人|通讯录|客户|销售线索|客户关系|会员管理|crm|contact[ s]/i,
  fitness: /健身|训练[计记日]|运动记录|跑步|锻炼|运动日志|workout|fitness|running tracker/i,
  calendar: /日历|日程|排期|会议预[订约]|课程表|日历表|预约|calendar|schedule|appointment/i,
  travel: /行程|旅行[规计]|旅游[规计攻]|旅行路[线书]|itinerary|trip planner|travel planner/i,
  recipes: /食谱|菜谱|烹饪|三餐计划|recipe|meal plan/i,
  links: /导航页|网址导航|链接管理|书签|收藏夹|bookmark|link directory/i,
  gallery:
    /作品集|摄影(师|作品|展)|相册|画廊|个人(网站|主页|简历|介绍)|portfolio|personal website|photo gallery/i,
  landing: /落地页|宣传页|官网|着陆页|品牌[网主]|产品介绍|公司主页|landing page|marketing site/i,
  shop: /商城|网店|电商|商店|购物车|点[单餐]|外卖|下单|售卖|在线商铺|卖.{1,8}(的|小)店|e-?commerce|shopping cart|online (shop|store)/i,
  focus:
    /番茄(时?钟|工作法|计时)|专注(计时|时钟|器|工具)|倒计时|计时器|每隔\s*\d+\s*分钟|pomodoro|countdown|timer\b/i,
  calculator: /计算器|四则运算|calculator/i,
  quiz: /答题|选择题|[题试]库|知识问答|测验|quiz|trivia/i,
  flashcards: /单词卡|背单词|闪卡|学习卡片|记忆卡片|flash ?cards?|vocabulary/i,
  picker:
    /转盘|随机(抽|选|点|挑|决定)|抽奖|抽签|吃什么|选择困难|帮我选|random (pick|choice)|spin the wheel/i,
  memory: /记忆(游戏|翻牌|配对)|翻牌|翻翻乐|配对游戏|memory (matching|game)/i,
  drawing: /画(板|布)|白板|涂鸦|绘画|画画|drawing|sketch ?pad|paint app/i,
  scene3d: /3d|三维|建模|立体场景|模型查看器|产品旋转|三维展示|立体展示/i,
  generic: /数据[表库]|表格|字段[：:是为]|信息登记|数据管理|spreadsheet|data table/i,
};

function grams(s: string) {
  const clean = s.toLowerCase().replace(/[\s\p{P}]/gu, "");
  return new Set(Array.from({ length: Math.max(0, clean.length - 1) }, (_, i) => clean.slice(i, i + 2)));
}
function textMatches(prompt: string, key: Kind) {
  const a = grams(prompt);
  return Math.max(
    ...corpus[key].map((sample) => {
      const b = grams(sample);
      return [...a].filter((x) => b.has(x)).length / Math.sqrt(Math.max(1, a.size * b.size));
    }),
  );
}

// Owner or status alone can just as easily belong to a CRM or a book list.
export function teamWorkflow(text: string) {
  if (/团队周报|项目进[度展]|项目管理|任务追踪|团队协作/.test(text)) return true;
  if (!/任务|项目|工单|看板|待办/.test(text)) return false;
  const stages = /多状态|切换状态|状态筛选|进行中|按状态|阶段|分栏|流转/.test(text);
  return (
    stages ||
    /团队|周报|协作|里程碑|多人/.test(text) ||
    (/负责人/.test(text) && !/个人|我的|今日|待办|打勾/.test(text))
  );
}

export function rankIntents(prompt: string, scores: Scores) {
  const workflow = teamWorkflow(prompt);
  return kinds
    .map((kind) => {
      const hit = signals[kind].exec(prompt);
      const position = hit?.index ?? Infinity;
      const semantic = scores[kind] ?? 0;
      const words = textMatches(prompt, kind);
      let score = semantic + words * 0.25;
      if (hit) score += (kind === "generic" ? 0.18 : 0.45) + 0.18 / (1 + position / 9);
      if (kind === "focus" && /\d+\s*分钟/.test(prompt) && hit) score += 0.25;
      if (kind === "ledger" && /记[账帐]/.test(prompt)) score += 0.32;
      if (kind === "kanban" && /看板/.test(prompt)) score += 0.1;
      // Collaboration requests are structurally closer to a multi-state board
      // than to a personal two-state checklist, even when the word "看板" is
      // omitted. Keep this deterministic so offline mode does not silently
      // degrade a team workflow into a private to-do list.
      if (workflow && kind === "kanban") score += 0.86;
      if (workflow && kind === "tasks") score -= 0.36;
      if (kind === "journal" && /读书笔记/.test(prompt)) score -= 0.36;
      return { kind, score, semantic, words, position, explicit: !!hit };
    })
    .sort((a, b) => b.score - a.score);
}

export function mentions(prompt: string, kind: Kind) {
  return signals[kind].test(prompt);
}

export function omitPageNames(prompt: string, pages: Kind[]) {
  for (const kind of pages) prompt = prompt.replace(signals[kind], "");
  return prompt;
}

export function route(prompt: string, scores: Scores) {
  const rank = rankIntents(prompt, scores);
  const [first, second] = rank;
  if (
    teamWorkflow(prompt) &&
    first.kind === "kanban" &&
    rank.every((x) => !x.explicit || ["kanban", "tasks", "generic"].includes(x.kind))
  )
    return "kanban";
  // When several tools are explicitly joined, weighting a detailed add-on
  // above a short main request should not change the first page.
  const lead = rank
    .filter((x) => x.explicit && x.kind !== "generic")
    .sort((a, b) => a.position - b.position)[0];
  if (
    lead &&
    first.position > lead.position &&
    first.explicit &&
    /[，,、+＋]|加一个|再加|配一个|同时|和|结合|with |and /i.test(
      prompt.slice(lead.position, first.position),
    ) &&
    !/读书笔记|习惯打卡/.test(prompt.slice(lead.position, first.position + 4))
  )
    return lead.kind;
  if (
    first.explicit ||
    first.words >= 0.19 ||
    first.semantic >= 0.64 ||
    (first.semantic >= 0.56 && first.score - second.score >= 0.048) ||
    (first.kind === "kanban" && teamWorkflow(prompt) && first.score >= 0.55)
  )
    return first.kind;
  return "generic";
}

export function companions(prompt: string, primary: Kind): Kind[] {
  const normalized = prompt.replace(
    /读书笔记|(?:日历|看板|表格)(?:展示|视图|模式)|每天打卡|打卡记录|倒计时结束|收支明细/g,
    "",
  );
  return rankIntents(normalized, {})
    .filter((x) => x.explicit && x.kind !== primary && x.kind !== "generic")
    .sort((a, b) => a.position - b.position)
    .filter(({ kind, position }) => {
      if (kind === "tasks" && primary === "kanban") return false;
      if (kind === "kanban" && primary === "tasks") return false;
      if (
        kind === "calendar" &&
        primary !== "focus" &&
        !/独立.{0,3}日历|日历[页和]|另.{0,4}日历/.test(prompt)
      )
        return false;
      if (kind === "habit" && primary === "fitness" && !/习惯/.test(prompt)) return false;
      if (kind === "landing" || (kind === "gallery" && primary === "landing")) return false;
      if (kind === "journal" && /笔记(字段|栏|内容|输入框)/.test(prompt)) return false;
      if (kind === "picker" && primary === "quiz") return false;
      const context = normalized.slice(Math.max(0, position - 18), position);
      if (/(不要|不需要|去掉|删除|移除|隐藏|取消)[^，。；、]{0,8}$/.test(context)) return false;
      return (
        /和|与|及|加|配|含|还|也|另|集成|组合|同时|结合|[+＋、，,]|and |with /i.test(context) ||
        (position < normalized.search(signals[primary]) &&
          /和|与|及|加|配上|组合|结合|[+＋、，,]|and |with /i.test(normalized.slice(position)))
      );
    })
    .map((x) => x.kind)
    .slice(0, 4);
}
