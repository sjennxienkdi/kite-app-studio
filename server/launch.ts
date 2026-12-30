import { spawn } from "node:child_process";

export async function alreadyRunning(url: string) {
  try {
    const res = await fetch(url + "api/settings", {
      redirect: "error",
      signal: AbortSignal.timeout(1400),
      headers: { "x-kite-client": "studio" },
    });
    return res.ok && (await res.json()).product === "kite-app-studio";
  } catch {
    return false;
  }
}

// Only the explicit Windows launcher passes --open. The URL is constructed
// from a loopback address and an integer port, never an arbitrary shell string.
export function openLocal(url: string) {
  if (process.platform !== "win32") return;
  const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
    stdio: "ignore",
    windowsHide: true,
    detached: true,
  });
  child.once("error", () => console.warn("请在浏览器打开 " + url));
  child.unref();
}
