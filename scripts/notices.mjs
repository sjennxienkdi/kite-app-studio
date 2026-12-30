import { readFileSync, writeFileSync } from "node:fs";

const file = (name) =>
  readFileSync(
    new URL(
      "../node_modules/" + name + (name === "esbuild" ? "/LICENSE.md" : "/LICENSE"),
      import.meta.url,
    ),
    "utf8",
  ).trim();
const installed = JSON.parse(
  readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"),
).packages;
const packages = Object.entries(installed)
  .filter(
    ([name, value]) =>
      name && !value.dev && !value.optional && !name.includes("/@types/") && !name.includes("/@esbuild/"),
  )
  .map(([name]) => name.slice("node_modules/".length));
const license = file("react").replace(
  /Copyright \(c\) Meta Platforms, Inc\. and affiliates\./,
  "Copyright (c) 2022 staoxiao",
);
const items = [
  "BAAI/bge-small-zh-v1.5\nBeijing Academy of Artificial Intelligence (BAAI)\nhttps://huggingface.co/BAAI/bge-small-zh-v1.5\nRevision 7999e1d3359715c523056ef9478215996d62a620\nKite converts the vocabulary and quantizes weights to four bits.\nUpstream library https://github.com/FlagOpen/FlagEmbedding/blob/master/LICENSE\n\n" +
    license,
];
const byLicense = new Map();
for (const pkg of packages) {
  const text = file(pkg);
  byLicense.set(text, [...(byLicense.get(text) ?? []), pkg]);
}
for (const [text, names] of byLicense) items.push(names.join(", ") + "\n\n" + text);
writeFileSync(
  new URL("../public/THIRD_PARTY_NOTICES.txt", import.meta.url),
  items.join("\n\n" + "-".repeat(72) + "\n\n") + "\n",
);
