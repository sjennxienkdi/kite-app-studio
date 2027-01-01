const allowedFiles: Record<string, string> = {
  obj: "model/obj",
  stl: "model/stl",
  glb: "model/gltf-binary",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export type PreviewFile = { file: Blob; name: string; type: string };

export function previewFile(file: unknown, filename: unknown): PreviewFile | undefined {
  if (!(file instanceof Blob) || file.size > 8 * 1024 * 1024 || typeof filename !== "string") return;
  const ext = filename.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  if (!ext || !Object.hasOwn(allowedFiles, ext)) return;
  const stem =
    filename
      .slice(0, -ext.length - 1)
      .replace(/[^\p{L}\p{N} _-]/gu, "_")
      .trim()
      .slice(0, 80) || "导出";
  return { file, name: stem + "." + ext, type: allowedFiles[ext] };
}

export function exportFile(body: string | Blob, name: string, type = "text/html;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
