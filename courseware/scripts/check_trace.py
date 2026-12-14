"""校验录制的 trace.json：100 张完整权重快照、字段齐全、base64 可解码、体积合理。

在 courseware/ 下运行（先 `uv sync` 建环境）：

    uv run python scripts/check_trace.py [trace.json 的路径]
"""

import base64
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

DEFAULT = ROOT.parent / "frontend" / "src" / "scenes" / "lesson01" / "mnist" / "trace.json"
SIZE_LIMIT = 4_500_000  # 100 张完整快照约 3.4 MB；上限留出余量
TOP_LEVEL = ["schema", "model", "dataset", "samples", "steps"]
STEP_FIELDS = ["epoch", "step", "loss", "acc", "sample", "W", "b", "scale"]
REMOVED_FIELDS = ["code", "lineVars", "checkpoints"]
MILESTONES = [1, 400, 2000, 8000, 20_000, 40_000, 60_000, 120_000, 180_000, 240_000, 300_000, 360_000]
SNAPSHOT_COUNT = 100

failures: list[str] = []


def check(ok: bool, message: str) -> None:
    if not ok:
        failures.append(message)


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def decode(text) -> bytes | None:
    """严格解码 base64：必须是无空白、带规范填充的标准编码。"""
    try:
        raw = base64.b64decode(text, validate=True)
    except Exception:
        return None
    return raw if base64.b64encode(raw).decode("ascii") == text else None


def check_samples(trace) -> None:
    samples = trace["samples"]
    check(isinstance(samples, list) and len(samples) >= 10, "samples 至少 10 张测试图")
    labels = []
    for i, s in enumerate(samples):
        check(isinstance(s, dict) and set(s) == {"label", "pixels"}, f"samples[{i}] 的字段应为 label 和 pixels")
        if not isinstance(s, dict):
            continue
        check(is_int(s.get("label")) and 0 <= s["label"] <= 9, f"samples[{i}].label 应是 0–9 的整数")
        raw = decode(s.get("pixels"))
        check(raw is not None and len(raw) == 784, f"samples[{i}].pixels 应是 784 个 uint8 的 base64")
        labels.append(s.get("label"))
    check(set(labels) == set(range(10)), "samples 应覆盖 0–9 每一类")


def check_against_data(trace) -> None:
    """数据在本地时，用测试集核对：samples 是每类第一张图；首尾快照的测试准确率；末张 > 90%。"""
    data_dir = ROOT / "data"
    if not (data_dir / "t10k-images-idx3-ubyte.gz").exists():
        print("（未找到 data/，跳过与测试集的核对）")
        return
    import numpy as np

    import data
    import mlp

    images = data.read_idx(data_dir / "t10k-images-idx3-ubyte.gz").reshape(-1, 784)
    test_labels = data.read_idx(data_dir / "t10k-labels-idx1-ubyte.gz")
    for s in trace["samples"]:
        if not isinstance(s, dict) or not is_int(s.get("label")):
            continue
        first = int(np.argmax(test_labels == s["label"]))
        raw = decode(s["pixels"])
        check(raw == images[first].tobytes(), f"样本 {s['label']} 与测试集第 {first} 张的像素不一致")

    sizes = trace["model"]["sizes"]
    mnist = data.load_mnist(data_dir)
    accs = []
    for index in (0, -1):
        s = trace["steps"][index]
        if not (isinstance(s, dict) and all(k in s for k in ("W", "b", "scale"))):
            return
        W, b = [], []
        for l in range(len(sizes) - 1):
            W.append(np.frombuffer(decode(s["W"][l]), dtype=np.int8).reshape(sizes[l + 1], sizes[l]) * s["scale"][l])
            b.append(np.frombuffer(decode(s["b"][l]), dtype=np.int8) * s["scale"][l])
        p = mlp.Params(sizes, W, b)
        hits = sum(
            mlp.forward(p, x, mlp.sigmoid).a[-1].argmax() == t.argmax()
            for x, t in zip(mnist.x_test, mnist.t_test)
        )
        accs.append(hits / len(mnist.x_test))
    print(f"快照在测试集上的准确率：step {trace['steps'][0]['step']} {accs[0]:.4f} → step {trace['steps'][-1]['step']} {accs[1]:.4f}")
    check(accs[1] > 0.9, f"末张权重快照的测试准确率只有 {accs[1]:.4f}，没有收敛到 90% 以上")


def check_steps(trace) -> None:
    sizes = trace["model"]["sizes"]
    n_train = trace["dataset"]["train"]
    steps = trace["steps"]
    check(isinstance(steps, list) and len(steps) == SNAPSHOT_COUNT, f"steps 应正好有 {SNAPSHOT_COUNT} 条完整快照")
    if not isinstance(steps, list):
        return
    prev = 0
    for i, s in enumerate(steps):
        if not isinstance(s, dict):
            check(False, f"steps[{i}] 应是对象")
            continue
        check(set(s) == set(STEP_FIELDS), f"steps[{i}] 的字段应为 {STEP_FIELDS}")
        if not set(STEP_FIELDS) <= set(s):
            continue
        check(is_int(s["epoch"]) and s["epoch"] >= 1, f"steps[{i}].epoch 应是正整数")
        check(is_int(s["step"]) and s["step"] > prev, f"steps[{i}].step 应递增")
        if is_int(s["epoch"]) and is_int(s["step"]):
            check(s["epoch"] == (s["step"] - 1) // n_train + 1, f"steps[{i}] 的 epoch 与 step 不对应")
        check(is_num(s["loss"]) and s["loss"] >= 0, f"steps[{i}].loss 应是非负数")
        check(is_num(s["acc"]) and 0 <= s["acc"] <= 1, f"steps[{i}].acc 应在 0–1 之间")
        check(is_int(s["sample"]) and 0 <= s["sample"] < n_train, f"steps[{i}].sample 应是训练集下标")
        prev = s["step"] if is_int(s["step"]) else prev
        for field, shape in (("W", [(sizes[l + 1], sizes[l]) for l in range(len(sizes) - 1)]),
                             ("b", [(sizes[l + 1],) for l in range(len(sizes) - 1)])):
            tensors = s[field]
            check(isinstance(tensors, list) and len(tensors) == len(shape), f"steps[{i}].{field} 应有 {len(shape)} 层")
            if not isinstance(tensors, list) or len(tensors) != len(shape):
                continue
            for l, (text, dims) in enumerate(zip(tensors, shape)):
                raw = decode(text)
                want = math.prod(dims)
                check(raw is not None and len(raw) == want, f"steps[{i}].{field}[{l}] 应是 {want} 个 int8 的 base64")
        scales = s["scale"]
        check(
            isinstance(scales, list) and len(scales) == len(sizes) - 1 and all(is_num(v) and v > 0 for v in scales),
            f"steps[{i}].scale 应是每层一个正数",
        )
    if isinstance(steps, list) and steps:
        first = steps[0].get("step") if isinstance(steps[0], dict) else None
        last = steps[-1].get("step") if isinstance(steps[-1], dict) else None
        check(first == 1, f"首张快照应在第 1 步，实际 {first}")
        check(last == 360_000, f"末张快照应在第 360000 步，实际 {last}")
        recorded = {s.get("step") for s in steps if isinstance(s, dict)}
        missing = [s for s in MILESTONES if s not in recorded]
        check(not missing, f"原来的 12 张里程碑快照步缺失：{missing}")


def report() -> None:
    """打印检查结果；有任何一项没过就以非零状态退出。"""
    for message in failures:
        print("✗", message)
    if failures:
        print(f"{len(failures)} 项检查未通过")
        sys.exit(1)
    print("全部检查通过")


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    size = path.stat().st_size
    check(size <= SIZE_LIMIT, f"文件 {size} 字节，超过上限 {SIZE_LIMIT}")
    try:
        trace = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        print(f"JSON 解析失败：{e}")
        sys.exit(1)
    if not isinstance(trace, dict):
        print("✗ 顶层应是对象")
        sys.exit(1)
    check(set(trace) == set(TOP_LEVEL), f"顶层字段应为 {TOP_LEVEL}，实际 {sorted(trace)}")
    for key in TOP_LEVEL:
        check(key in trace, f"缺少顶层字段 {key}")
    for key in REMOVED_FIELDS:
        check(key not in trace, f"顶层不应再有 {key}")
    if failures:
        report()

    check(trace["schema"] == 2, "schema 应为 2")
    model, dataset = trace["model"], trace["dataset"]
    check(isinstance(model, dict) and isinstance(dataset, dict), "model 和 dataset 应是对象")
    for key in ("samples", "steps"):
        check(isinstance(trace[key], list), f"{key} 应是数组")
    if failures:
        report()

    sizes = model.get("sizes")
    check(
        isinstance(sizes, list) and len(sizes) >= 2 and all(is_int(n) and n >= 1 for n in sizes),
        "model.sizes 应是至少两层的单元数",
    )
    check(model.get("activation") == "sigmoid", "model.activation 应为 sigmoid")
    check(
        dataset.get("name") == "MNIST" and dataset.get("train") == 60000 and dataset.get("test") == 10000,
        "dataset 应为 MNIST，训练 60000、测试 10000",
    )
    check_samples(trace)
    if isinstance(sizes, list) and len(sizes) >= 2 and all(is_int(n) and n >= 1 for n in sizes):
        check_steps(trace)
    try:
        check_against_data(trace)
    except (IndexError, KeyError, TypeError, ValueError) as e:
        check(False, f"与测试集核对时出错：{e}")

    steps = trace["steps"]
    print(f"{path.name}：{size} 字节（上限 {SIZE_LIMIT}）")
    print(f"{len(steps)} 张完整权重快照 + {len(trace['samples'])} 张测试图；snapshot 位置 0–{len(steps) - 1}，"
          f"训练步 {steps[0]['step']} → {steps[-1]['step']}")
    report()


if __name__ == "__main__":
    main()
