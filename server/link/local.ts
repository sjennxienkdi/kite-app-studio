import { createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { connect } from "./connector";
import { Quota, usage } from "./quota";
import { DatabaseSync } from "node:sqlite";
import { limits } from "./policy";

// Docker restores the connector after reboot. An expired or fully consumed
// grant must stay disconnected, without a container restart loop.
function idle() {
  console.log("演示授权已结束，已停止连接。");
  const timer = setInterval(() => {}, 86_400_000);
  const stop = () => clearInterval(timer);
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

function boot() {
  const config = JSON.parse(readFileSync("/app/target.json", "utf8"));
  if (
    !/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(config.relay) ||
    !Number.isSafeInteger(config.expires)
  )
    throw Error("Invalid target");
  if (process.argv[2] === "--usage") {
    const db = new DatabaseSync("/data/quota.sqlite", { readOnly: true });
    try {
      console.log(
        JSON.stringify({
          ...usage(db),
          dailyLimit: limits.daily,
          totalLimit: limits.total,
          expires: config.expires,
        }),
      );
    } finally {
      db.close();
    }
    return;
  }
  if (Date.now() >= config.expires) return idle();
  const env = parseEnv(readFileSync("/run/secrets/kite_model", "utf8"));
  if (
    !/^http:\/\/(?:127\.0\.0\.1|localhost):3425\/v1\/?$/.test(env.OPENAI_BASE_URL ?? "") ||
    !env.OPENAI_MODEL
  )
    throw Error("Expected Magpie");
  const quota = new Quota("/data/quota.sqlite");
  if (quota.usage().total >= limits.total) {
    quota.close();
    return idle();
  }
  const link = connect({
    url: config.relay.replace(/^https:/, "wss:") + "/link",
    provider: {
      baseUrl: "http://host.docker.internal:3425/v1",
      apiKey: env.OPENAI_API_KEY ?? "",
      model: env.OPENAI_MODEL,
      models: [
        ...new Set([env.OPENAI_MODEL, ...(env.KITE_MODELS ?? "").split(",").map((s) => s.trim())]),
      ],
    },
    privateKey: createPrivateKey(readFileSync("/run/secrets/kite_identity")),
    expires: config.expires,
    quota,
    log: (message) => console.log(message),
  });
  const watch = setInterval(() => {
    if (Date.now() >= config.expires || (!link.active && quota.usage().total >= limits.total)) {
      stop();
      idle();
    }
  }, 15_000);
  const stop = () => {
    clearInterval(watch);
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
    link.close();
    quota.close();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
try {
  boot();
} catch {
  console.error("演示连接未启动。请检查授权有效期、本地配置与文件读取权限。");
  process.exitCode = 1;
}
