// Builds two independent, allowlisted directories. Only outputs/link/cloud may leave this computer.
import { build } from "esbuild";
import { createPrivateKey, createPublicKey, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const identity = join(root, ".kite-link");
const keyPath = join(identity, "identity.pem");
const configPath = join(identity, "grant.json");
const valid = (s) => typeof s === "string" && /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(s);
if (process.argv.includes("--init")) {
  const site = process.env.KITE_SITE_ORIGIN,
    relay = process.env.KITE_DEMO_RELAY;
  if (!valid(site) || !valid(relay) || site === relay)
    throw Error("Two distinct Railway HTTPS origins required");
  if (existsSync(configPath) || existsSync(keyPath))
    throw Error("Refusing to overwrite an existing connection");
  mkdirSync(identity, { recursive: true, mode: 0o700 });
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), {
    flag: "wx",
    mode: 0o600,
  });
  writeFileSync(
    configPath,
    JSON.stringify({ site, relay, expires: Date.now() + 28 * 86400000 }, null, 2),
    { flag: "wx", mode: 0o600 },
  );
}
if (!existsSync(configPath) || !existsSync(keyPath))
  throw Error("Run npm run build:link -- --init with the site and relay origins first.");
const { site, relay, expires } = JSON.parse(readFileSync(configPath, "utf8"));
if (
  !valid(site) ||
  !valid(relay) ||
  site === relay ||
  !Number.isSafeInteger(expires) ||
  expires <= Date.now()
)
  throw Error("Invalid or expired demo grant");
const privateKey = createPrivateKey(readFileSync(keyPath));
if (privateKey.asymmetricKeyType !== "ed25519") throw Error("Unexpected connector key");
const publicKey = createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64");
const image = readFileSync(join(root, "Dockerfile"), "utf8").match(
  /^ARG NODE_IMAGE=(node:24-alpine@sha256:[0-9a-f]{64})$/m,
)?.[1];
if (!image) throw Error("Missing pinned Node image");
for (const cloud of [true, false]) {
  const dir = join(root, "outputs", "link", cloud ? "cloud" : "connector");
  mkdirSync(dir, { recursive: true });
  const config = cloud ? "site.json" : "target.json";
  const files = ["Dockerfile", "index.cjs", "NOTICES.txt", config];
  const result = await build({
    absWorkingDir: root,
    platform: "node",
    format: "cjs",
    target: "node24",
    bundle: true,
    minify: true,
    write: false,
    legalComments: "inline",
    metafile: true,
    entryPoints: ["server/link/" + (cloud ? "remote" : "local") + ".ts"],
    define: { "process.env.WS_NO_BUFFER_UTIL": '"1"', "process.env.WS_NO_UTF_8_VALIDATE": '"1"' },
  });
  if (
    cloud &&
    Object.keys(result.metafile.inputs).some((n) =>
      /^server\/(?!link\/(?:policy|relay|remote)\.ts$)/.test(n),
    )
  )
    throw Error("The public relay must not contain the host server.");
  const code = result.outputFiles[0].text;
  if (
    cloud &&
    /OPENAI_API_KEY|host\.docker\.internal|3425\/v1|BEGIN PRIVATE KEY|\/chat\/completions|\/run\/secrets/.test(
      code,
    )
  )
    throw Error("Unexpected private connector reference in cloud artifact.");
  writeFileSync(join(dir, "index.cjs"), code);
  writeFileSync(
    join(dir, config),
    JSON.stringify(cloud ? { site, publicKey, expires } : { relay, expires }),
  );
  const licenses = ["ws", "zod"].map(
    (name) => name + "\n" + readFileSync(join(root, "node_modules", name, "LICENSE"), "utf8"),
  );
  writeFileSync(join(dir, "NOTICES.txt"), licenses.join("\n\n"));
  writeFileSync(
    join(dir, "Dockerfile"),
    [
      "FROM " + image,
      "WORKDIR /app",
      "ENV NODE_ENV=production",
      cloud ? "ENV PORT=8080" : "RUN mkdir -p /data && chown node:node /data",
      "COPY index.cjs " + config + " NOTICES.txt ./",
      "USER node",
      ...(cloud ? ["EXPOSE 8080"] : []),
      'CMD ["node","index.cjs"]',
      "",
    ].join("\n"),
  );
  if (readdirSync(dir, { withFileTypes: true }).some((e) => !e.isFile() || !files.includes(e.name)))
    throw Error("Unexpected file in staging directory");
}
console.log(
  "Private connector and public relay built separately. Grant expires " + new Date(expires).toISOString(),
);
