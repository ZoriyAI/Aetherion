"""Offline CPU worker. One framed request, no history, no server or network client."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def verified(name, expected):
    path = Path(sys.argv[1]) / name
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected:
            raise ValueError("Model identity changed")
    return str(path)


def main():
    texts = json.load(sys.stdin)
    if not 1 <= len(texts) <= 4097 or not all(isinstance(s, str) and 0 < len(s) <= 2048 for s in texts):
        raise ValueError("Invalid embedding request")
    tokenizer = Tokenizer.from_file(verified("tokenizer.json", "2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8"))
    tokenizer.enable_truncation(max_length=128)
    tokenizer.enable_padding(pad_id=tokenizer.token_to_id("<pad>") or 0, pad_token="<pad>")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    model = verified("model.onnx", "98a01d88b7de996cdea58c32ca71208c09968d143798814b2ea09d3439dc334f")
    session = ort.InferenceSession(model, sess_options=options, providers=["CPUExecutionProvider"])
    for offset in range(0, len(texts), 16):
        enc = tokenizer.encode_batch(texts[offset:offset + 16])
        tensors = {"input_ids": [item.ids for item in enc], "attention_mask": [item.attention_mask for item in enc],
                   "token_type_ids": [item.type_ids for item in enc]}
        feed = {k.name: np.array(tensors[k.name], dtype=np.int64) for k in session.get_inputs()}
        hidden = session.run(None, feed)[0]
        mask = feed["attention_mask"][..., None].astype(np.float32)
        pooled = (hidden * mask).sum(axis=1) / mask.sum(axis=1)
        pooled /= np.linalg.norm(pooled, axis=1, keepdims=True)
        if pooled.shape != (len(enc), 384) or not np.isfinite(pooled).all():
            raise ValueError("Invalid output")
        sys.stdout.buffer.write(pooled.astype("<f4").tobytes())


if __name__ == "__main__":
    main()
