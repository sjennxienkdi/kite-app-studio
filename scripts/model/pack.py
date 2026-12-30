"""Pack BAAI/bge-small-zh-v1.5 from its official safetensors checkpoint.

python -m pip install numpy safetensors
python scripts/model/pack.py /path/to/snapshot
Only needed to reproduce the prepacked, MIT licensed model.
"""
from pathlib import Path
import sys
import json
import numpy as np
from safetensors import safe_open

root = Path(sys.argv[1])
out = Path(__file__).resolve().parents[2] / "public" / "model"
out.mkdir(exist_ok=True, parents=True)
f = safe_open(root / "model.safetensors", framework="np")
vocab = json.loads((root / "tokenizer.json").read_text(encoding="utf8"))["model"]["vocab"]
words = sorted(vocab, key=vocab.get)
(out / "vocab.json").write_text(json.dumps(words, ensure_ascii=False, separators=(',', ':')), encoding="utf8")
assert len(words) == 21128

def write_bin(path, keys):
    # Blocks of 64 share a scale, stored as fp32. Low nibble comes first.
    with (out / path).open("wb") as dest:
        for key in keys:
            w = f.get_tensor(key).astype("<f4")
            if "position_embeddings" in key:
                w = w[:128]
            if "token_type_embeddings" in key:
                w = w[0]
            if w.ndim == 1 or "position_embeddings" in key:
                dest.write(w.tobytes())
                continue
            x = w.reshape(-1, 64)
            factors = np.maximum(abs(x).max(axis=1, keepdims=True) / 7, 1e-9)
            quant = (np.rint(x / factors).clip(-7, 7) + 8).astype(np.uint8)
            # Least squares scale for fixed integer levels.
            q = quant.astype("<f4") - 8
            scales = (q * x).sum(1) / np.maximum(1, (q ** 2).sum(1))
            dest.write(scales.astype("<f4").tobytes())
            dest.write((quant[:, 0::2] | (quant[:, 1::2] << 4)).tobytes())
    print(path, (out / path).stat().st_size)

write_bin("lexicon.q4", ["embeddings.word_embeddings.weight"])
keys = ["embeddings." + k for k in ("position_embeddings.weight", "token_type_embeddings.weight",
                                   "LayerNorm.weight", "LayerNorm.bias")]
for i in range(4):
    for block in ["attention.self.query", "attention.self.key", "attention.self.value",
                  "attention.output.dense", "attention.output.LayerNorm",
                  "intermediate.dense", "output.dense", "output.LayerNorm"]:
        for suffix in ("weight", "bias"):
            keys.append(f"encoder.layer.{i}.{block}.{suffix}")
write_bin("encoder.q4", keys)
