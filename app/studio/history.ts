import { diffLines } from "diff";
import type { Revision } from "../../lib/domain/blueprint";

export function versionMatches(versions: Revision[], query: string) {
  const needle = query.trim().toLocaleLowerCase();
  return versions
    .flatMap((revision, index) => {
      if (
        !needle ||
        [
          revision.request,
          revision.summary,
          "v" + (index + 1),
          "版本 " + (index + 1),
          revision.modelName ?? "",
        ].some((s) => s.toLocaleLowerCase().includes(needle))
      )
        return [{ revision, index }];
      return [];
    })
    .reverse();
}
export type DiffBlock = { kind: "same" | "add" | "remove"; start: number; count: number; text: string };
export function compareVersions(before: string, after: string) {
  const normalize = (s: string) => s.replace(/\r\n?/g, "\n");
  if (normalize(before) === normalize(after)) return { blocks: [] as DiffBlock[], added: 0, removed: 0 };
  const changes = diffLines(normalize(before), normalize(after), { timeout: 120, maxEditLength: 1600 });
  // Keep comparison bounded for large generated rewrites; the user can
  // always inspect both previews or source texts without freezing the tab.
  if (!changes) return null;
  let oldLine = 1,
    newLine = 1,
    added = 0,
    removed = 0;
  const blocks = changes.map(({ added: isNew, removed: isOld, count, value }): DiffBlock => {
    const start = isOld ? oldLine : newLine;
    if (isNew) added += count;
    else oldLine += count;
    if (isOld) removed += count;
    else newLine += count;
    return { kind: isNew ? "add" : isOld ? "remove" : "same", count, start, text: value };
  });
  return { blocks, added, removed };
}
