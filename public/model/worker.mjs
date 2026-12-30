import { createEncoder, similarities } from "./bge.mjs";
async function get(name, asJson = false) {
  const r = await fetch(new URL(name, import.meta.url));
  if (!r.ok) throw new Error("Model asset unavailable");
  return asJson ? r.json() : r.arrayBuffer();
}
let ready;
async function load() {
  const [vocab, lexicon, encoder, rows, vectors] = await Promise.all([
    get("vocab.json", true),
    get("lexicon.q4"),
    get("encoder.q4"),
    get("intents.json", true),
    get("intents.f32"),
  ]);
  if (rows.length * 512 * 4 !== vectors.byteLength) throw new Error("Incompatible index");
  return { encode: createEncoder(vocab, lexicon, encoder), rows, vectors: new Float32Array(vectors) };
}
self.onmessage = async ({ data: { id, text } }) => {
  try {
    const model = await (ready ??= load());
    if (text)
      self.postMessage({ id, scores: similarities(model.encode(text), model.vectors, model.rows) });
    else self.postMessage({ id, warmed: true });
  } catch {
    ready = undefined;
    self.postMessage({ id, error: true });
  }
};
