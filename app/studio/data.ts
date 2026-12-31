import type { Output, StorageState } from "../../lib/domain/blueprint";

type FieldMap = Record<string, string>;
export type DataGroup = {
  key: string;
  sub?: string;
  protected: boolean;
  id: string;
  label: string;
  rows: unknown[];
  fields: FieldMap;
  array: boolean;
};
const names: FieldMap = {
  id: "ID",
  title: "标题",
  name: "名称",
  done: "完成",
  example: "示例",
  star: "收藏",
  checks: "打卡日期",
  createdAt: "创建时间",
  _createdDay: "添加日期",
  _completedDay: "完成日期",
  updatedAt: "更新时间",
  date: "日期",
  amount: "金额",
  note: "备注",
  status: "状态",
  items: "明细",
};
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function fieldNames(fields: FieldMap, key: string) {
  return Object.hasOwn(fields, key) ? fields[key] : Object.hasOwn(names, key) ? names[key] : key;
}
// Do not execute application code or assume a storage key is a known data model.
export function readGroups(snapshot: StorageState, output: Output): DataGroup[] {
  const groups: DataGroup[] = [];
  for (const [key, raw] of Object.entries(snapshot)) {
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      /* Plain strings are valid localStorage entries. */
    }
    const section =
      output.type === "app"
        ? output.plan.sections.find((s) => "kite:records:" + s.id === key)
        : undefined;
    const fields = section ? Object.fromEntries(section.fields.map((f) => [f.key, f.label])) : {};
    const label =
      section?.title || (key === "kite:records:ledger:budget" ? "月度预算" : key || "未命名数据");
    const mixed = record(value) && Object.values(value).some(Array.isArray);
    const add = (sub: string | undefined, v: unknown) =>
      groups.push({
        key,
        sub,
        protected: mixed && sub === undefined,
        id: JSON.stringify([key, sub]),
        label: sub === undefined ? label : sub + " · " + label,
        rows: Array.isArray(v) ? v : [v],
        fields,
        array: Array.isArray(v),
      });
    if (mixed && record(value)) {
      const singles = Object.create(null);
      let tables = 0;
      for (const [k, v] of Object.entries(value)) {
        if (Array.isArray(v) && tables < 40) {
          add(k, v);
          tables++;
        } else singles[k] = v;
      }
      if (Object.keys(singles).length) add(undefined, singles);
    } else add(undefined, value);
  }
  return groups.sort((a, b) => Number(b.array) - Number(a.array));
}
export function cells(row: unknown, fields: FieldMap) {
  const stringify = (value: unknown) =>
    value == null
      ? ""
      : typeof value === "boolean"
        ? value
          ? "是"
          : "否"
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
  if (!record(row)) return [{ key: "", label: "值", text: stringify(row) }];
  return Object.entries(row).map(([key, value]) => ({
    key,
    label: fieldNames(fields, key),
    text: stringify(value),
  }));
}
export function dataTitle(row: unknown, index: number) {
  if (record(row))
    for (const key of ["title", "name", "petName", "label", "text", "product", "date", "id"]) {
      if (Object.hasOwn(row, key) && typeof row[key] === "string" && row[key].trim())
        return row[key].slice(0, 100);
    }
  return "第 " + (index + 1) + " 项";
}
// Preserve the source index through filtering, including identical primitive rows.
export function matchingIndexes(group: DataGroup, query: string) {
  const q = query.trim().toLowerCase();
  const indexes: number[] = [];
  group.rows.forEach((row, i) => {
    if (
      !q ||
      cells(row, group.fields).some(
        ({ label, text }) => label.toLowerCase().includes(q) || text.toLowerCase().includes(q),
      )
    )
      indexes.push(i);
  });
  return indexes;
}
export function searchRows(group: DataGroup, query: string) {
  return matchingIndexes(group, query).map((i) => group.rows[i]);
}

export function editGroup(
  snapshot: StorageState,
  group: DataGroup,
  remove?: number,
): Record<string, string | null> {
  const { key, sub } = group;
  if (group.protected || !Object.hasOwn(snapshot, key))
    throw Error("这组设置包含关联数据，请在预览中修改。");
  if (!group.array) {
    if (remove !== undefined || sub !== undefined) throw Error("这一组没有可删除的记录。");
    return { [key]: null };
  }
  const raw = JSON.parse(snapshot[key]) as unknown;
  const rows = sub === undefined ? raw : record(raw) && Object.hasOwn(raw, sub) ? raw[sub] : undefined;
  if (!Array.isArray(rows) || JSON.stringify(rows) !== JSON.stringify(group.rows))
    throw Error("数据已变更，请刷新后再试。");
  if (remove !== undefined && (!Number.isSafeInteger(remove) || remove < 0 || remove >= rows.length))
    throw Error("这条记录已不存在。");
  // Arbitrary applications can keep large integer IDs inside the same object.
  // Refuse destructive edits when JSON round-tripping would change a sibling.
  JSON.parse(snapshot[key], (_name, value) => {
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
    )
      throw Error("数据中有超长数字，请在应用中修改。");
    return value;
  });
  if (remove === undefined) rows.length = 0;
  else rows.splice(remove, 1);
  return { [key]: JSON.stringify(raw) };
}

export function groupCSV(group: DataGroup, rows: unknown[]) {
  const keys = new Set<string>();
  for (const row of rows) {
    if (!record(row)) throw Error("当前格式适合用 JSON 导出。");
    for (const k of Object.keys(row)) {
      keys.add(k);
      if (keys.size > 100 || keys.size * rows.length > 180000)
        throw Error("表格过宽或过长，请改用 JSON 导出。");
    }
  }
  if (!keys.size) throw Error("没有可以导出的表格列。");
  const quote = (v: string) => {
    // Resist spreadsheet formula evaluation, including prefixed whitespace.
    if (/^\s*[=+@-]|^[\t\r\n]/.test(v) && !/^-\d+(\.\d+)?$/.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  const columns = Array.from(keys);
  const records = rows.map((row) => {
    const values = new Map(cells(row, group.fields).map((x) => [x.key, x.text]));
    return columns.map((k) => quote(values.get(k) ?? "")).join(",");
  });
  return (
    "\uFEFF" + [columns.map((k) => quote(fieldNames(group.fields, k))).join(","), ...records].join("\r\n")
  );
}
