"""录制 MNIST 上 MLP 的 100 张权重快照，供前端「MNIST 上的 MLP」一节回放。

真实训练一个 784 → 32 → 10 的 MLP（纯 numpy，逐样本梯度下降），
在 100 个回放位置对应的训练步上各存一张完整权重快照（int8 量化 + 每层一个 scale），
同时记下这一步的损失、累计训练准确率和训练样本下标，产出 trace.json。

在 courseware/ 下运行（先 `uv sync` 建环境）：

    uv run python scripts/record_trace.py
    uv run python scripts/check_trace.py

随机种子和样本顺序固定，重复运行产出逐字节相同的 trace.json。
"""

import base64
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

import data  # noqa: E402
import mlp  # noqa: E402

SEED = 2024
SIZES = [784, 32, 10]
INIT_SCALE = 0.1  # 784 个输入，初始权重太大会让隐藏单元一开始就饱和
LR = 0.5
EPOCHS = 6

# 100 张快照的训练步（首 1，尾 360000）：第 1 步、开头变化最快的阶段，
# 之后大致每 400 步一张、每轮结束一张。原来的 12 张里程碑快照
# （1/400/2000/8000/20000/40000/60000/120000/180000/240000/300000/360000）都在其中。
SNAPSHOT_STEPS = [
    1, 400, 2000, 4800, 8000, 10800, 14000, 16800, 20000, 24800,
    27200, 30000, 34800, 37200, 40000, 44800, 47200, 50000, 54800, 60000,
    63600, 67200, 70800, 74800, 78400, 82400, 86000, 90000, 93600, 97200,
    100800, 104800, 108400, 112400, 116000, 120000, 123600, 127200, 130800, 134800,
    138400, 142400, 146000, 150000, 153600, 157200, 160800, 164800, 168400, 172400,
    176000, 180000, 183600, 187200, 190800, 194800, 198400, 202400, 206000, 210000,
    213600, 217200, 220800, 224800, 228400, 232400, 236000, 240000, 243600, 247200,
    250800, 254800, 258400, 262400, 266000, 270000, 273600, 277200, 280800, 284800,
    288400, 292400, 296000, 300000, 303600, 307200, 310800, 314800, 318400, 322400,
    326000, 330000, 333600, 337200, 340800, 344800, 348400, 352400, 356000, 360000,
]
OLD_SNAPSHOTS = [1, 400, 2000, 8000, 20_000, 40_000, 60_000, 120_000, 180_000, 240_000, 300_000, 360_000]

OUT = ROOT.parent / "frontend" / "src" / "scenes" / "lesson01" / "mnist" / "trace.json"


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def quantize(p):
    """int8 量化：每层一个 scale = max|W|,|b| / 127，w ≈ int8 × scale。"""
    W, b, scale = [], [], []
    for w, bb in zip(p.W, p.b):
        s = float(f"{max(np.abs(w).max(), np.abs(bb).max()) / 127:.6g}")
        W.append(b64(np.clip(np.rint(w / s), -127, 127).astype(np.int8).tobytes()))
        b.append(b64(np.clip(np.rint(bb / s), -127, 127).astype(np.int8).tobytes()))
        scale.append(s)
    return W, b, scale


def accuracy(p, X, T) -> float:
    """逐样本前向，输出最大值的下标等于标签下标的算对。"""
    hits = 0
    for x, t in zip(X, T):
        if mlp.forward(p, x, mlp.sigmoid).a[-1].argmax() == t.argmax():
            hits += 1
    return hits / len(X)


def train(mnist):
    """真实训练；在 SNAPSHOT_STEPS 上记下这一步更新后的完整权重快照。"""
    assert len(SNAPSHOT_STEPS) == 100 and SNAPSHOT_STEPS == sorted(set(SNAPSHOT_STEPS))
    assert SNAPSHOT_STEPS[0] == 1 and SNAPSHOT_STEPS[-1] == 360_000
    assert set(OLD_SNAPSHOTS) <= set(SNAPSHOT_STEPS)
    wanted = set(SNAPSHOT_STEPS)
    rng = np.random.default_rng(SEED)
    p = mlp.init_params(SIZES, rng, scale=INIT_SCALE)
    x_train, t_train = mnist.x_train, mnist.t_train
    steps = []
    seen = hits = 0

    print(f"初始：测试准确率 {accuracy(p, mnist.x_test, mnist.t_test):.4f}")
    for epoch in range(1, EPOCHS + 1):
        for i in rng.permutation(len(x_train)):
            out = mlp.train_step(p, x_train[i], t_train[i], LR)
            seen += 1
            hits += int(out.cache.a[-1].argmax() == t_train[i].argmax())
            if seen not in wanted:
                continue
            W, b, scale = quantize(out.after)
            steps.append({
                "epoch": epoch,
                "step": seen,
                "loss": round(float(out.loss), 6),
                "acc": round(hits / seen, 4),
                "sample": int(i),
                "W": W,
                "b": b,
                "scale": scale,
            })
        print(f"第 {epoch} 轮结束：测试准确率 {accuracy(p, mnist.x_test, mnist.t_test):.4f}")
    return p, steps, hits / seen


def test_samples(mnist):
    """测试集里 0–9 各取第一张，像素还原成 0–255 的 uint8，按行优先存。"""
    labels = mnist.t_test.argmax(axis=1)
    out = []
    for digit in range(10):
        i = int(np.argmax(labels == digit))
        pixels = np.rint(mnist.x_test[i] * 255).astype(np.uint8)
        out.append({"label": digit, "pixels": b64(pixels.tobytes())})
    return out


def dump(trace) -> str:
    """紧凑的 JSON：顶层键各占一行，samples 和 steps 每条记录一行，便于查看和 diff。"""
    parts = []
    for key, value in trace.items():
        if key in ("samples", "steps"):
            rows = ",\n".join(json.dumps(v, ensure_ascii=False, separators=(",", ":")) for v in value)
            parts.append(f"{json.dumps(key)}:[\n{rows}\n]")
        else:
            parts.append(f"{json.dumps(key)}:{json.dumps(value, ensure_ascii=False, separators=(',', ':'))}")
    return "{\n" + ",\n".join(parts) + "\n}\n"


def main():
    if hasattr(sys.stdout, "reconfigure"):
        # Windows 上输出被重定向时按本地代码页编码，中文可能编不出来；统一用 UTF-8。
        sys.stdout.reconfigure(encoding="utf-8")
    mnist = data.load_mnist()
    p, steps, online_acc = train(mnist)
    trace = {
        "schema": 2,
        "model": {"sizes": SIZES, "activation": "sigmoid"},
        "dataset": {"name": "MNIST", "train": len(mnist.x_train), "test": len(mnist.x_test)},
        "samples": test_samples(mnist),
        "steps": steps,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(dump(trace), encoding="utf-8", newline="\n")

    print(f"网络 {'→'.join(map(str, SIZES))}（sigmoid），逐样本梯度下降，lr={LR}，{EPOCHS} 轮，种子 {SEED}")
    print(f"训练结束：在线训练准确率 {online_acc:.4f}，训练集评估 {accuracy(p, mnist.x_train, mnist.t_train):.4f}，"
          f"测试集评估 {accuracy(p, mnist.x_test, mnist.t_test):.4f}")
    print(f"轨迹：{len(steps)} 张完整权重快照（{steps[0]['step']} → {steps[-1]['step']} 步），"
          f"{OUT.stat().st_size} 字节 → {OUT}")


if __name__ == "__main__":
    main()
