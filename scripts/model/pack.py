"""Pack BAAI/bge-small-zh-v1.5 from its official safetensors checkpoint.

uv run --locked python scripts/model/pack.py /path/to/snapshot --check
Only needed to reproduce the prepacked, MIT licensed model.
"""

import argparse
import json
from filecmp import cmp
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from safetensors import safe_open

MODEL_DIR = Path(__file__).resolve().parents[2] / "public" / "model"


def write_bin(f, out, path, keys):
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
            scales = (q * x).sum(1) / np.maximum(1, (q**2).sum(1))
            dest.write(scales.astype("<f4").tobytes())
            dest.write((quant[:, 0::2] | (quant[:, 1::2] << 4)).tobytes())
    print(path, (out / path).stat().st_size)


def pack(root, out):
    vocab = json.loads((root / "tokenizer.json").read_text(encoding="utf8"))["model"][
        "vocab"
    ]
    words = sorted(vocab, key=vocab.get)
    if len(words) != 21128:
        raise ValueError("Unexpected vocabulary size. Check the BGE snapshot revision.")
    keys = [
        "embeddings." + k
        for k in (
            "position_embeddings.weight",
            "token_type_embeddings.weight",
            "LayerNorm.weight",
            "LayerNorm.bias",
        )
    ]
    for i in range(4):
        for block in (
            "attention.self.query",
            "attention.self.key",
            "attention.self.value",
            "attention.output.dense",
            "attention.output.LayerNorm",
            "intermediate.dense",
            "output.dense",
            "output.LayerNorm",
        ):
            for suffix in ("weight", "bias"):
                keys.append(f"encoder.layer.{i}.{block}.{suffix}")
    with safe_open(root / "model.safetensors", framework="np") as f:
        write_bin(f, out, "lexicon.q4", ["embeddings.word_embeddings.weight"])
        write_bin(f, out, "encoder.q4", keys)
    (out / "vocab.json").write_text(
        json.dumps(words, ensure_ascii=False, separators=(",", ":")), encoding="utf8"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument(
        "--check", action="store_true", help="Compare bytes without replacing assets"
    )
    args = parser.parse_args()
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=MODEL_DIR.parent) as temp:
        pack(args.snapshot, Path(temp))
        for name in ("lexicon.q4", "encoder.q4", "vocab.json"):
            src, target = Path(temp) / name, MODEL_DIR / name
            if args.check:
                if not target.is_file() or not cmp(src, target, shallow=False):
                    raise SystemExit(f"Rebuilt asset differs: {name}")
            else:
                src.replace(target)
    print(
        "All three model assets are byte-identical."
        if args.check
        else "Rebuilt local BGE assets."
    )


if __name__ == "__main__":
    main()
