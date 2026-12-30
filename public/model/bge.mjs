// Inference-only BERT for BAAI/bge-small-zh-v1.5, one unpadded sequence.
// Indexing and Web Workers share the same tokenizer and quantized weights.
const D = 512,
  FF = 2048,
  HEAD = 64,
  BLOCK = 64;
const zeros = (n) => new Float32Array(n);

function unpack(scales, packed, first, length) {
  const dest = zeros(length);
  for (let i = 0; i < length; i += 2) {
    const b = packed[(first + i) >> 1],
      f = scales[(first + i) >> 6];
    dest[i] = ((b & 15) - 8) * f;
    dest[i + 1] = ((b >> 4) - 8) * f;
  }
  return dest;
}

function readWeights(buffer) {
  let offset = 0;
  function floats(length) {
    const result = new Float32Array(buffer, offset, length);
    offset += length * 4;
    return result;
  }
  function dense(width, height) {
    const scale = floats((width * height) / BLOCK);
    const bytes = new Uint8Array(buffer, offset, (width * height) / 2);
    offset += bytes.length;
    return [unpack(scale, bytes, 0, width * height), floats(height)];
  }
  const norm = () => [floats(D), floats(D)];
  const pos = floats(128 * D),
    type = floats(D),
    start = norm();
  const layers = Array.from({ length: 4 }, () => ({
    q: dense(D, D),
    k: dense(D, D),
    v: dense(D, D),
    att: dense(D, D),
    ln1: norm(),
    up: dense(D, FF),
    down: dense(FF, D),
    ln2: norm(),
  }));
  if (offset !== buffer.byteLength) throw new Error("Incompatible encoder");
  return { pos, type, start, layers };
}

function wordPiece(text, vocab) {
  const ids = [101];
  const pieces =
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Mn}/gu, "")
      .match(/[a-z0-9]+|[^\s]/gu) || [];
  for (const token of pieces) {
    if (ids.length >= 127) break;
    if (vocab.has(token)) {
      ids.push(vocab.get(token));
      continue;
    }
    let start = 0;
    const parts = [];
    while (start < token.length && token.length < 101) {
      let end = token.length,
        id;
      while (start < end) {
        id = vocab.get((start ? "##" : "") + token.slice(start, end));
        if (id !== undefined) break;
        end--;
      }
      if (id === undefined) break;
      parts.push(id);
      start = end;
    }
    if (start === token.length) ids.push(...parts);
    else ids.push(100);
  }
  return ids.slice(0, 127).concat(102);
}

function layerNorm(x, [gamma, beta], residual) {
  for (let t = 0; t < x.length; t += D) {
    let sum = 0,
      sq = 0;
    for (let i = t; i < t + D; ++i) {
      if (residual) x[i] += residual[i];
      sum += x[i];
      sq += x[i] * x[i];
    }
    const mean = sum / D;
    const inverse = 1 / Math.sqrt(Math.max(0, sq / D - mean * mean) + 1e-12);
    for (let i = 0; i < D; ++i) x[t + i] = (x[t + i] - mean) * inverse * gamma[i] + beta[i];
  }
  return x;
}

// Reuse the current weight row across tokens to stay in CPU cache.
function project(x, width, [weight, bias], gelu = false) {
  const height = bias.length,
    y = zeros((x.length / width) * height);
  for (let r = 0, row = 0; r < height; ++r, row += width) {
    for (let t = 0, p = r; t < x.length; t += width, p += height) {
      let a = bias[r],
        b = 0,
        c = 0,
        d = 0;
      for (let i = row, j = t; i < row + width; i += 4, j += 4) {
        a += weight[i] * x[j];
        b += weight[i + 1] * x[j + 1];
        c += weight[i + 2] * x[j + 2];
        d += weight[i + 3] * x[j + 3];
      }
      const z = a + b + c + d;
      y[p] = gelu ? 0.5 * z * (1 + Math.tanh(0.79788456 * z * (1 + 0.044715 * z * z))) : z;
    }
  }
  return y;
}

function attention(x, layer) {
  const q = project(x, D, layer.q),
    k = project(x, D, layer.k),
    v = project(x, D, layer.v);
  const result = zeros(x.length),
    n = x.length / D,
    scores = zeros(n);
  for (let t = 0; t < q.length; t += HEAD) {
    const h = t % D;
    let peak = -Infinity,
      sum = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < HEAD; j++) s += q[t + j] * k[i * D + h + j];
      scores[i] = s / 8;
      peak = Math.max(peak, scores[i]);
    }
    for (let i = 0; i < n; i++) sum += scores[i] = Math.exp(scores[i] - peak);
    for (let i = 0; i < n; i++) {
      const prob = scores[i] / sum;
      for (let j = 0; j < HEAD; j++) result[t + j] += prob * v[i * D + h + j];
    }
  }
  return layerNorm(project(result, D, layer.att), layer.ln1, x);
}

export function createEncoder(words, lexicon, weights) {
  const vocab = new Map(words.map((word, i) => [word, i]));
  const size = words.length * D;
  const scales = new Float32Array(lexicon, 0, size / BLOCK);
  const packed = new Uint8Array(lexicon, scales.byteLength, size / 2);
  const { pos, type, start, layers } = readWeights(weights);
  return (text) => {
    const ids = wordPiece(text, vocab);
    let x = zeros(ids.length * D);
    for (const [i, id] of ids.entries()) {
      const e = unpack(scales, packed, id * D, D);
      for (let j = 0; j < D; j++) x[i * D + j] = e[j] + type[j] + pos[i * D + j];
    }
    layerNorm(x, start);
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      let a = attention(x, layer);
      if (i === layers.length - 1) a = a.subarray(0, D);
      x = layerNorm(project(project(a, D, layer.up, true), FF, layer.down), layer.ln2, a);
    }
    const length = Math.hypot(...x);
    return x.map((v) => v / length);
  };
}

export function similarities(vector, data, names) {
  const result = {};
  for (let i = 0; i < names.length; i++) {
    let score = 0;
    for (let k = 0; k < D; k++) score += vector[k] * data[i * D + k];
    const name = names[i];
    result[name] = Math.max(score, result[name] ?? -1);
  }
  return result;
}
