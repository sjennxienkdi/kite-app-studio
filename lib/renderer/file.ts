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
