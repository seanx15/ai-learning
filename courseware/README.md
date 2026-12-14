# 配套代码：多层感知机与 MNIST 训练轨迹

这次分享的配套 Python 代码：纯 numpy 的多层感知机，以及给前端「MNIST 上的 MLP」一节录制训练轨迹的脚本。
配套代码是独立的 uv 项目，只依赖 numpy，不依赖前端环境。

## 目录

| 路径 | 内容 |
|---|---|
| `src/mlp.py` | 前向、反向、更新、损失，以及一步训练的 `train_step` |
| `src/data.py` | MNIST 本地读取（IDX 解压读取）、归一化到 0–1、one-hot 标签、训练/测试划分 |
| `scripts/record_trace.py` | 真实训练 784 → 32 → 10 的 MLP，录制 100 张完整权重快照 |
| `scripts/check_trace.py` | 校验 100 张快照的字段、可解码性、样本与体积 |
| `data/` | MNIST 原始文件的本地存放（约 11 MB；需手动下载放入，不纳入版本库） |
| `uv.lock` | 锁定的依赖版本（numpy 2.5.5） |

产物：`../frontend/src/scenes/lesson01/mnist/trace.json`。

## 运行

```sh
cd courseware
uv sync                                # 建 .venv，只装 numpy
uv run python scripts/record_trace.py  # 读取 data/、训练 6 轮、写出 trace.json，约 1 分钟
uv run python scripts/check_trace.py   # 校验 trace.json
```

- 需要 Python ≥ 3.12（开发时用的是 3.15.2）和 `uv`；`uv sync` 会按 `uv.lock` 建 `.venv`（只装 numpy）。
- 数据需手动放到 `data/` 下（四个 `.gz`，见下节；不纳入版本库，不联网下载）。`record_trace.py` 需要它；`check_trace.py` 不依赖 `data/`（有数据时会额外核对样本像素与测试准确率）。
- 随机种子和每轮的样本顺序都是固定的，重复运行得到逐字节相同的 `trace.json`。

## 数学与约定

`src/mlp.py` 与 `frontend/src/engine/models.ts` 是同一组公式、同一套约定：

- `W[l]` 的形状是 (输出数, 输入数)，第 o 行是到第 o 个神经元的权重；`b[l]` 的形状是 (输出数,)。
- 修正误差 Δ = −∂E/∂in；`dW`、`db` 是权重的修正量（修正方向），不是数学梯度，参数用 `+= lr × 修正量` 更新。
- 损失是半平方误差 E = ½ Σ_k (t_k − a_k)²。
- `cache` 里的 `ins[l]` 就是 `models.ts` 里的 `in[l]`（`in` 是 Python 关键字）。

`train_step` 仍保留 8 行源码（`mlp.py` 第 111–118 行）；页面回放步骤下方的源码块默认打开 `mlp.py`，静态高亮这 8 行。轨迹不再录制行号/`lineVars`，回放也没有逐行代码面板或步进/速度控制。

## 训练设置与实测

| 项 | 值 |
|---|---|
| 网络 | 784 → 32 → 10，sigmoid |
| 损失 | 半平方误差 |
| 优化 | 逐样本梯度下降（批量大小 1），学习率 0.5 |
| 轮数 | 6，共 360 000 步 |
| 初始参数 | W ~ U(−0.1, 0.1)，b = 0 |
| 样本顺序 | `np.random.default_rng(2024)`，每轮 `permutation` 一次 |
| 训练集准确率（训练后全量评估） | 0.9623 |
| 测试集准确率 | 0.9518 |

每轮结束时的测试准确率：0.9410、0.9414、0.9483、0.9487、0.9494、0.9518。

## 轨迹格式

`trace.json` 为 3 417 174 字节（约 3.4 MB），上限 4.5 MB。顶层字段：

| 字段 | 内容 |
|---|---|
| `schema` | 2 |
| `model` | `{ "sizes": [784, 32, 10], "activation": "sigmoid" }` |
| `dataset` | `{ "name": "MNIST", "train": 60000, "test": 10000 }` |
| `samples` | 10 张测试图：0–9 各取测试集里第一张。`pixels` 是 784 个 uint8（0–255）按行优先的 base64 |
| `steps` | 100 张完整权重快照的记录，见下；不再有 `code`/`lineVars`/`checkpoints` |

`steps[i]` 的字段：

| 字段 | 含义 |
|---|---|
| `epoch` | 第几轮，从 1 起 |
| `step` | 全局训练步数，从 1 起；`epoch = ⌊(step − 1) / 60000⌋ + 1` |
| `loss` | 这一步前向算出的半平方误差（参数更新之前），保留 6 位小数 |
| `acc` | 到这一步为止的训练准确率：预测对的步数 ÷ 已训练的步数，保留 4 位小数 |
| `sample` | 这一步用的训练样本在训练集里的下标 |
| `W`、`b`、`scale` | 每张快照都有：这一步更新**之后**的完整权重（int8 量化 + 每层一个 scale） |

记录了哪些步：100 张完整快照，首 1、尾 360000；第 1 步、开头变化最快的阶段、之后大致每 400 步一张、每轮结束一张。完整列表见 `scripts/record_trace.py` 的 `SNAPSHOT_STEPS`；原来的 12 个里程碑步（1、400、2000、8000、20000、40000、60000、120000、180000、240000、300000、360000）都包含在内。页面每个回放位置（0–99，显示 1–100）就是一张快照，不再抽 100 个位置、也没有「12 张快照 + 88 个复用位置」。

权重快照的读法：

- `W[l]`：第 l 层的权重矩阵，形状 (输出数, 输入数)，第 o 行是到第 o 个神经元的权重；按行优先展开成 int8（−127…127）后 base64。第 0 层是 32 × 784。
- `b[l]`：第 l 层的偏置，形状 (输出数,)。
- `scale[l]`：第 l 层的反量化系数，6 位有效数字；`w ≈ int8 × scale`，`W[l]` 和 `b[l]` 共用。

每张快照约 34 KB，100 张合计约 3.4 MB；快照位置与训练步一一对应（前端的 `REPLAY_STEPS` 直接取 `steps[i].step`）。

## 怎么录的

1. 固定随机种子与每轮样本顺序，真实训练 6 轮；`mlp.train_step` 直接返回这一步的 `cache`、`loss`（更新前）、`after`（更新后参数）等。
2. 训练循环里累计预测正确的样本数；当训练步落在 `SNAPSHOT_STEPS` 里时，记下 `epoch`、`step`、`loss`、`acc`、`sample`，并对更新后的 `after` 做 int8 量化，写入 `W`/`b`/`scale`。
3. 不再使用 `sys.settrace`、行号或 `ast`；回放面板也没有逐行代码，源码块直接展示完整 `mlp.py` / `data.py`（`train_step` 8 行静态高亮）。

## `check_trace.py` 检查什么

- 文件不超过 4 500 000 字节，JSON 能解析，`schema` 为 2，顶层字段正好是 `schema/model/dataset/samples/steps`；不再有 `code`/`lineVars`/`checkpoints`。
- `samples` 覆盖 0–9，每张是 784 个 uint8。
- `steps` 正好 100 条，每条都带 `W`、`b`、`scale`；字段类型/取值范围正确，步号严格递增，`epoch` 与 `step` 对应；每层 base64 可解码且长度与张量尺寸一致；首 1、尾 360000，12 个原里程碑步都在。
- `data/` 在本地时，核对 `samples` 是测试集每类第一张图的原始像素；并把首末两张快照按上面的读法解码，在测试集上评估，末次快照的准确率要超过 90%。

## 数据

MNIST 取自 <https://ossci-datasets.s3.amazonaws.com/mnist/>，与 <https://storage.googleapis.com/cvdf-datasets/mnist/> 逐字节一致（测试集两个文件已比对）。`data.py` 只读本地文件，不联网下载；需要以下四个文件，放在 `data/` 下：

| 文件 |
|---|
| `train-images-idx3-ubyte.gz` |
| `train-labels-idx1-ubyte.gz` |
| `t10k-images-idx3-ubyte.gz` |
| `t10k-labels-idx1-ubyte.gz` |

仓库不含 `data/`（已在 `courseware/.gitignore` 里忽略）；按上表手动下载四个文件放入 `data/` 即可。
