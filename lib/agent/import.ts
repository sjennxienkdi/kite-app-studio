import { LIMITS, type ImportedData } from "../domain/blueprint";

// CSV/TSV parser with quoted separators, doubled quotes and newlines.
export function readSheet(source: string, filename: string): ImportedData {
  if (new TextEncoder().encode(source).length > LIMITS.upload) throw new Error("表格不能超过 64 KB");
  const text = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/^\n+/, "");
  const sep = text.split("\n")[0].includes("\t") ? "\t" : ",";
  const matrix: string[][] = [];
  let quote = false,
    row: string[] = [],
    token = "";
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? "\n";
    if (c === '"') {
      if (quote && text[i + 1] === '"') {
        token += '"';
        i++;
      } else if (quote || !token) quote = !quote;
      else token += c;
    } else if (!quote && (c === sep || c === "\n")) {
      if (token.trim().length > 3000) throw new Error("单个单元格最多 3000 字");
      row.push(token.trim());
      token = "";
      if (c === "\n") {
        if (row.some(Boolean)) matrix.push(row);
        row = [];
      }
    } else token += c;
  }
  if (quote) throw new Error("表格中有未闭合的引号");
  const [columns, ...rows] = matrix;
  if (
    !columns?.length ||
    columns.some((c) => !c || c.length > 28) ||
    columns.length > 16 ||
    columns.length !== new Set(columns).size
  )
    throw new Error("首行需包含 1–16 个不重复的列名，每个最多 28 字");
  if (rows.length > 50 || rows.some((r) => r.length !== columns.length))
    throw new Error("请提供最多 50 行数据，并确保每行列数相同");
  return { columns, rows, filename };
}
