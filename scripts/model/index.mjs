import { readFileSync, writeFileSync } from "node:fs";
import { createEncoder, similarities } from "../../public/model/bge.mjs";
import corpus from "../../lib/agent/intents.json" with { type: "json" };
const root = new URL("../../public/model/", import.meta.url);
const read = (name) => readFileSync(new URL(name, root));
const binary = (name) => Uint8Array.from(read(name)).buffer;
const encode = createEncoder(JSON.parse(read("vocab.json")), binary("lexicon.q4"), binary("encoder.q4"));
const queries = process.argv.slice(2);
if (queries.length) {
  const names = JSON.parse(read("intents.json"));
  const data = new Float32Array(binary("intents.f32"));
  for (const q of queries) {
    const start = performance.now();
    const scores = similarities(encode(q), data, names);
    console.log(
      q,
      Math.round(performance.now() - start) + "ms",
      Object.entries(scores)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([k, v]) => k + " " + v.toFixed(3)),
    );
  }
} else {
  const names = [],
    vectors = [];
  for (const [key, requests] of Object.entries(corpus)) {
    for (const sample of requests) {
      names.push(key);
      vectors.push(Buffer.from(encode(sample).buffer));
    }
    console.log("Indexed", key, names.length);
  }
  writeFileSync(new URL("intents.json", root), JSON.stringify(names));
  writeFileSync(new URL("intents.f32", root), Buffer.concat(vectors));
}
