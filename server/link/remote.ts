import { createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRelay } from "./relay";

const config = JSON.parse(readFileSync("/app/site.json", "utf8"));
if (!/^https:\/\/[a-z0-9.-]+$/.test(config.site) || !Number.isSafeInteger(config.expires))
  throw Error("Invalid site settings");
const publicKey = createPublicKey({
  key: Buffer.from(config.publicKey, "base64"),
  type: "spki",
  format: "der",
});
if (publicKey.asymmetricKeyType !== "ed25519") throw Error("Missing connector identity");
const relay = createRelay({ publicKey, site: config.site, expires: config.expires, railway: true });
relay.server.listen(Number(process.env.PORT || 8080), "0.0.0.0");
process.on("SIGTERM", () => relay.close());
