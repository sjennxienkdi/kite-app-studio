import type { Field, ImportedData, Row, Section } from "../domain/blueprint";
import { field } from "./catalog";

const common: [RegExp, string, Field["type"], string[]?][] = [
  [/优先级|priority/i, "优先级", "select", ["普通", "优先", "紧急"]],
  [/负责人|经办人|指派给|assignee|owner/i, "负责人", "text"],
  [/截止日期|到期日|截止时间|deadline|due date/i, "截止日期", "date"],
  [/开始日期/, "开始日期", "date"],
  [/结束日期/, "结束日期", "date"],
  [/创建时间|创建日期/, "创建日期", "date"],
  [/手机号|联系电话|电话|phone/i, "电话", "tel"],
  [/邮箱|email/i, "邮箱", "email"],
  [/地址/, "地址", "text"],
  [/微信号/, "微信号", "text"],
  [/标签|tags?\b/i, "标签", "text"],
  [/备注|说明栏/i, "备注", "textarea"],
  [/评分|星级|rating/i, "评分", "select", ["未评分", "5 星", "4 星", "3 星", "2 星", "1 星"]],
  [/数量|quantity/i, "数量", "number"],
  [/金额|amount/i, "金额", "number"],
  [/价格|单价|price/i, "价格", "number"],
  [/体重/, "体重", "number"],
  [/身高/, "身高", "number"],
  [/时长/, "时长", "number"],
  [/作者/, "作者", "text"],
  [/地点/, "地点", "text"],
  [/心情/, "心情", "select", ["开心", "平静", "疲惫", "难过", "期待"]],
  [/分类|类别|category/i, "分类", "select", ["个人", "工作", "生活", "其他"]],
  [/状态栏|进度状态/, "状态", "select", ["待处理", "进行中", "已完成"]],
];
const preferred: Record<string, string> = {
  优先级: "priority",
  负责人: "owner",
  截止日期: "date",
  日期: "date",
  分类: "category",
  状态: "stage",
  备注: "memo",
  数量: "qty",
  价格: "price",
  金额: "amount",
  电话: "tel",
  邮箱: "email",
  标签: "tag",
};
export const splitList = (value: string) =>
  value
    .split(/[|、,，/；;和及]+/u)
    .map((t) => t.replace(/^[\s“”「」"'\[\]]+|[\s“”「」"'\[\]]+$/g, ""))
    .filter((t) => t && t.length <= 32)
    .slice(0, 16);

function guess(label: string, values: string[] = []): Field["type"] {
  const valid = values.filter(Boolean);
  if (/电话|手机|tel|phone/i.test(label)) return "tel";
  if (/时间|time\b/i.test(label) && !/日期/.test(label)) return "time";
  if (
    /日期|生日|日子|date|到期/i.test(label) ||
    (valid.length && valid.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)))
  )
    return "date";
  if (/邮箱|邮件|e-?mail/i.test(label)) return "email";
  if (/网址|链接|url|website/i.test(label)) return "url";
  if (/备注|评价|详情|内容|描述|说明|笔记|简介|comment|description/i.test(label)) return "textarea";
  if (
    /单价|价格|金额|数量|预算|件数|费用|时长|工时|分钟|分数|天数|体重|身高|水量|油量|次数|里程|热量|年龄|人数|容量|成本|销量|薪资|薪水|计数|成绩|price|amount|num(ber)?|count/i.test(
      label,
    ) ||
    (valid.length && valid.every((v) => /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v)))
  )
    return "number";
  return "text";
}

function uniqueKey(fields: Field[], label: string) {
  // Rows outlive a version. Numbering visible fields would reuse a removed
  // column's values, including after branching from an earlier revision.
  const semantic = Object.hasOwn(preferred, label) ? preferred[label] : undefined;
  if (semantic && !fields.some((f) => f.key === semantic)) return semantic;
  let key: string;
  do {
    key = "c_" + crypto.randomUUID().replaceAll("-", "").slice(0, 24);
  } while (fields.some((f) => f.key === key));
  return key;
}
function parseLabel(text: string) {
  return text
    .replace(
      /^(?:字段|列名|包括|添加|新增|增加|加上|记录|包含|显示|有|设置|支持|每条|可选|一个|一列|一项|以下)+[：:]?/,
      "",
    )
    .replace(/(?:字段|功能|这一列|这一项|这几项|列|等信息|等字段|等)$/, "")
    .trim();
}
export function appendColumn(s: Section, label: string, type?: Field["type"], options?: string[]) {
  label = parseLabel(label);
  if (
    !label ||
    label.length > 20 ||
    s.fields.length >= 18 ||
    /^(的|个|一|支持|并|和|可以|所有|新的|更多|自定义|数据|字段|页面|颜色|任务|按钮|选项)$/.test(label)
  )
    return;
  const found = s.fields.find(
    (f) =>
      f.label === label || f.key === preferred[label] || (label.length > 1 && f.label.includes(label)),
  );
  if (found) {
    if (options?.length) {
      found.options = options;
      found.type = "select";
    }
    return;
  }
  const defaults = common.find(([, name]) => name === label);
  const selectOptions =
    options ?? defaults?.[3] ?? (label === "状态" ? ["待处理", "进行中", "已完成"] : undefined);
  s.fields.push(
    field(
      uniqueKey(s.fields, label),
      label,
      selectOptions ? "select" : (type ?? defaults?.[2] ?? guess(label)),
      selectOptions,
    ),
  );
}

// A browser silently empties invalid values in typed inputs. Keep ambiguous
// imported columns as text so editing a different field is lossless.
function sheetType(label: string, cells: string[]): Field["type"] {
  const values = cells.filter(Boolean);
  if (values.some((v) => v.includes("\n") || v.length > 240)) return "textarea";
  if (/^(编号|序号|条码|邮编|工号|学号|id|sku|code|isbn)$/i.test(label)) return "text";
  const type = guess(label, values);
  if (
    type === "number" &&
    values.some((v) => !/^[-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) || !Number.isFinite(Number(v)))
  )
    return "text";
  if (
    type === "date" &&
    values.some(
      (v) =>
        !(
          /^\d{4}-\d\d-\d\d$/.test(v) &&
          Number.isFinite(Date.parse(v)) &&
          new Date(v).toISOString().startsWith(v)
        ),
    )
  )
    return "text";
  if (type === "time" && values.some((v) => !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v)))
    return "text";
  if (type === "email" && values.some((v) => !/^[^\s@]+@[^\s@]+$/.test(v))) return "text";
  if (type === "url" && values.some((v) => !/^https?:\/\/[^\s]+$/i.test(v))) return "text";
  return type;
}

export function fromSheet(s: Section, data: ImportedData) {
  s.initialData = "imported";
  const longTitle = data.rows.some((row) => row[0].includes("\n") || row[0].length > 240);
  s.fields = [field("title", data.columns[0], longTitle ? "textarea" : "text")];
  for (const [i, label] of data.columns.entries()) {
    if (i === 0) continue;
    const key = uniqueKey(s.fields, label);
    const values = data.rows.map((row) => row[i]);
    const choices = [...new Set(values)];
    if (
      s.view === "board" &&
      /状态$|^status$/i.test(label) &&
      !s.fields.some((f) => f.key === "stage") &&
      choices.length >= 2 &&
      choices.length <= 16 &&
      choices.every((v) => v && v.length <= 60)
    ) {
      s.fields.push(field("stage", label, "select", choices));
      continue;
    }
    s.fields.push(field(key === "stage" ? "column" + i : key, label, sheetType(label, values)));
  }
  s.rows = data.rows.map((row) => Object.fromEntries(s.fields.map((f, i) => [f.key, row[i] ?? ""])));
  if (s.view === "board" && !s.fields.some((f) => f.key === "stage"))
    s.fields.push(
      field("stage", data.columns.includes("状态") ? "看板状态" : "状态", "select", [
        "待开始",
        "进行中",
        "已完成",
      ]),
    );
  s.options.export = true;
  if (s.fields.some((f) => f.type === "number")) s.options.chart = true;
}

// Suppress only the calculated metric. A separate "数量" input in the
// same request (e.g. stock quantity followed by a summary) remains a field.
function withoutMetrics(prompt: string) {
  return prompt.replace(
    /(?:各(?:个|类|种)?(?:状态|类别|分类|负责人|阶段|成员|项目|任务)?|(?:统计|汇总|显示|计算|展示)(?:各|每|所有|全部|不同|按)?[^。；，,\n、]{0,10}?)(?:的)?(?:数量|计数|总数)(?!字段|列|输入框)/g,
    "",
  );
}

export function requestedColumns(prompt: string): string[] {
  prompt = withoutMetrics(prompt);
  const groups = prompt.match(
    /(?:字段(?:包括|包含|分别是|为|有|是|如下)?|表头(?:为|是)?|列名(?:为|是)?|需要记录|用来记录|分别记录|每条记录(?:有|包括|包含)?|包括|包含|记录|columns?|fields?)\s*[:：为]?\s*([^。\n!！；;]{2,140})/i,
  );
  if (!groups) return [];
  let group = groups[1].split(
    /(?:，|,)?(?:可以|支持|并|需要|要求|能够|按|最好|带有|能按|添加|可按|展示|能增|用来|统计|界面|使用|风格|还能|显示|颜色|查询|搜索|排序|提供|以便)/,
  )[0];
  group = group.replace(/^[^，,]+(?:的|：)(?=[^，,、]{1,6}[、,，])/, "");
  const labels = splitList(group)
    .map(parseLabel)
    .filter(
      (x) =>
        x &&
        x.length <= 14 &&
        !/搜索|筛选|统计|导出|图表|打卡|切换|模式|新增|删除|编辑|图|主题|功能|增删改查|管理系统|排序|看板|日历|按钮|页面|记录表|todo|清单/i.test(
          x,
        ),
    );
  return [...new Set(labels)];
}

export function customizeFields(s: Section, prompt: string, isEdit: boolean) {
  if (s.view === "special" && !["gallery", "shop", "landing"].includes(s.kind)) return;
  const labels = requestedColumns(prompt);
  const measurements = withoutMetrics(prompt);
  if (s.kind === "generic" && !isEdit && labels.length > 0) {
    s.fields = [field("title", labels[0])];
    for (const label of labels.slice(1)) appendColumn(s, label);
  } else if (
    labels.length > 1 &&
    (/字段|列名/.test(prompt) ||
      (!["habit", "tasks", "kanban", "picker", "reading"].includes(s.kind) &&
        /包括|包含|(?:记录|输入)[^。]{0,22}、/.test(prompt)))
  ) {
    for (const label of labels) {
      if (
        /^(?:日期|时间|收支|收入|支出|名称|描述|标题|状态|金额|分类|类型|项目|任务|书名|内容|分类统计)$/.test(
          label,
        ) &&
        (s.fields.some((f) => f.label.includes(label)) ||
          (s.kind === "ledger" && ["收入", "支出", "类型"].includes(label)))
      )
        continue;
      appendColumn(s, label);
    }
  }
  if (s.kind !== "generic" || !labels.length || isEdit) {
    for (const [pattern, label, type, options] of common) {
      if (!pattern.test(prompt)) continue;
      if (/^(?:数量|计数)$/.test(label) && !pattern.test(measurements)) continue;
      if (
        !isEdit &&
        !/带|有|显示|支持|包括|添加|列|可设|标注|可以|可选|设置|记录|按|含|修改|输入|字段|自定义/.test(
          prompt,
        )
      )
        continue;
      if (label === "备注" && s.fields.some((f) => f.type === "textarea")) continue;
      if (label === "时长" && s.fields.some((f) => f.label.includes("时长"))) continue;
      if (
        label === "分类" &&
        /分类统计|分类筛选/.test(prompt) &&
        s.fields.some((f) => f.type === "select")
      )
        continue;
      if (!s.fields.some((f) => f.label === label || f.key === preferred[label]))
        appendColumn(s, label, type, options);
    }
  }
  for (const m of prompt.matchAll(
    /(?:添加|新增|增加|加入|加上|加)(?:一个|一列|一项|个)?(?:名为|叫)?[“「"']?([^，,。；;、\s]{1,12}?)[」”"']?(?:的)?(?:字段|这一列|输入框|栏|列)(?=[，。；,、\s]|并|和|同时|$)/g,
  )) {
    appendColumn(s, m[1]);
  }
  for (const m of prompt.matchAll(
    /(分类|类别|状态|优先级|标签|分组)(?:选项)?(?:改为|改成|分为|包括|包含|有|是|为|[：:])([^。\n；;]{2,70})/g,
  )) {
    const values = splitList(
      m[2].split(/(?:，|,)?(?:支持|可以|并|增加|要求|显示|允许|需要|按|提供|用|把)/)[0],
    );
    if (values.length >= 2) appendColumn(s, m[1] === "类别" ? "分类" : m[1], "select", values);
  }
  const del = prompt.match(/(?:删除|移除|去掉|删掉|不需要|不要)(?:这个|该)?[「“"]?([^，。；\s]{1,16})/);
  if (del) {
    const label = del[1].replace(/[」”"]|这一?列|字段|选项|一栏|输入框/g, "");
    if (
      !["title", "amount", "flow", "stage", "price", "qty", "date"].includes(
        s.fields.find((f) => f.label === label)?.key ?? "",
      )
    )
      s.fields = s.fields.filter((f) => f.label !== label);
  }
  if (isEdit) {
    for (const f of s.fields) {
      const rename = prompt.match(
        /(?:把|将)?[「“"]?([^，。；\s]{1,12}?)[」”"]?(?:字段)?(?:改名为|改为|改成|换成)[「“"]?([^，。；\s」”"]{1,12})/,
      );
      if (rename?.[1] === f.label && !/标题|名称|主色/.test(rename[1]) && !rename[2].includes("、"))
        f.label = rename[2];
    }
  }
}

export function namedRows(values: string[]): Row[] {
  return values.map((title) => ({ title }));
}
