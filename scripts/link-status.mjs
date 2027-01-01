// This owner's console reads aggregate counts only. No tickets or model API calls.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const project = "kite-demo-ai";
const compose = ["compose", "-p", project, "-f", "compose.link.yaml"];
const volume = project + "_quota";

function docker(...options) {
  const r = spawnSync("docker", options, { cwd, encoding: "utf8", windowsHide: true, timeout: 20000 });
  if (r.status !== 0)
    throw Error("无法读取本机连接器。请核对 Docker Desktop 是否已运行，以及连接器是否已初始化。");
  return r.stdout.trim();
}

async function check() {
  const host =
    process.env.DOCKER_HOST || docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}");
  const context = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}");
  if (![host, context].every((address) => /^(unix|npipe):\/\//.test(address)))
    throw Error("请切回本机 Docker 引擎。不能把演示连接器交给远程引擎。");
  const owner = JSON.parse(readFileSync(new URL("../.kite-link/grant.json", import.meta.url), "utf8"));
  const valid = (s) => typeof s === "string" && /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(s);
  if (
    !valid(owner.site) ||
    !valid(owner.relay) ||
    owner.site === owner.relay ||
    !Number.isSafeInteger(owner.expires)
  )
    throw Error("授权配置无效。");
  if (args.includes("--preflight")) {
    if (Date.now() >= owner.expires) throw Error("授权已过期。");
    return;
  }
  if (
    docker("volume", "inspect", volume, "--format", '{{index .Labels "com.docker.compose.project"}}') !==
    project
  )
    throw Error("未找到本项目的用量记录。");
  const running = !!docker(...compose, "ps", "--status", "running", "-q", "connector");
  const task = ["node", "--no-warnings", "index.cjs", "--usage"];
  const usage = JSON.parse(
    running
      ? docker(...compose, "exec", "-T", "connector", ...task)
      : docker(
          "run",
          "--rm",
          "--pull=never",
          "--network=none",
          "--read-only",
          "--cap-drop=ALL",
          "--security-opt=no-new-privileges",
          "--mount",
          "type=volume,source=" + volume + ",target=/data,readonly",
          "kite-demo-ai-connector:local",
          ...task,
        ),
  );
  const expired = Date.now() >= usage.expires;
  const spent = usage.total >= usage.totalLimit;
  const end = new Date(usage.expires).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  console.log("最近 24 小时  " + usage.today + " / " + usage.dailyLimit + " 次");
  console.log("本次授权累计  " + usage.total + " / " + usage.totalLimit + " 次");
  console.log("授权截至北京时间 " + end + "，也可能因累计用量提前结束。");
  if (expired || spent) return console.log("本次授权已结束。端侧模式仍可用。");
  if (!running) return console.log("公网智能模式已暂停。端侧模式仍可用。");
  let state, count;
  const deadline = Date.now() + (args.includes("--wait") ? 30000 : 0);
  do {
    try {
      const res = await fetch(owner.relay + "/status", {
        headers: { Origin: owner.site },
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const info = await res.json();
        state = info.state;
        count = info.models?.length;
        if (state === "online" || state === "exhausted") break;
      }
    } catch {
      /* Quota reporting also works if the Internet connection is down. */
    }
    if (Date.now() >= deadline) break;
    await wait(1500);
  } while (Date.now() < deadline);
  if (state === "online" && count > 0)
    return console.log("公网智能模式在线，可用模型 " + count + " 个。");
  if (state === "exhausted") return console.log("共享额度已用完。端侧模式仍可用。");
  console.log(
    state === "offline"
      ? "连接器正在运行，但智能服务离线。请检查本机网关和网络。"
      : "连接器正在运行，暂时无法从这台电脑核实公网状态。",
  );
  if (args.includes("--wait")) process.exitCode = 1;
}
check().catch((e) => {
  console.error(
    e.code === "ENOENT"
      ? "未找到授权配置，请参阅 docs/online-model.md。"
      : e instanceof SyntaxError
        ? "无法读取授权状态。请核对本机配置和连接器版本。"
        : e.message,
  );
  process.exitCode = 1;
});
