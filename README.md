# 从神经元到大模型：神经网络怎么学会认数字

AI 入门分享第 1 课《从感知机到多层感知机》的完整材料：一个可离线打开的单文件交互页面，加上配套的纯 numpy Python 代码、讲义与演示设计。

- 分享页面（已构建，双击离线打开）：[`frontend/dist/AI-01.html`](frontend/dist/AI-01.html)——7 节 13 步，公式、图表、交互演示、源码块全部内联，不联网。
- 配套 Python 代码：`courseware/src/mlp.py`（前向、反向、更新）、`courseware/src/data.py`（MNIST 本地读取）与录制/校验脚本。
- 文档：`courseware/lessons/01-perceptron-mlp/讲义.md`、`演示设计.md`；`courseware/README.md`（配套代码、trace 格式与校验）；`frontend/src/scenes/lesson01/README.md`（前端实现约定）。

## 目录

| 路径 | 内容 |
|---|---|
| `frontend/` | React 19 + Vite 8 + Tailwind 4 + shadcn（Base UI）前端；`src/scenes/lesson01/` 按 7 节组织场景 |
| `frontend/dist/AI-01.html` | 已构建的系列单文件页面（`pnpm build` 的产物，随仓库提交，约 7.7 MB；命名规则 `AI-NN.html`） |
| `frontend/scripts/check.mjs` | 整页浏览器回归（320 条断言；需本机 Chrome） |
| `frontend/src/scenes/lesson01/mnist/trace.json` | 100 张完整权重快照（约 3.4 MB；录制产物，随仓库提交） |
| `courseware/` | 独立 uv 项目：纯 numpy 的 MLP、MNIST 读取、100 张快照的录制与校验；`lessons/` 放讲义与演示设计 |
| `courseware/data/` | MNIST 原始数据（手动下载放入；不纳入版本库） |
| `分享大纲.md` | 4 次分享的整体规划（旧版结构，未随本期页面更新） |

## 环境准备

- Node.js ≥ 22（开发用的是 26.14）与 pnpm 12（`frontend/package.json` 的 `packageManager` 锁定 `pnpm@12.26.0`；可用 `corepack enable` 启用，或直接安装 pnpm）。
- Python ≥ 3.12 与 [uv](https://docs.astral.sh/uv/)（配套代码是 uv 项目）。
- 可选：本机 Chrome（只跑浏览器回归 `pnpm check` 时需要）。

## 前端：安装、构建、验证

```sh
cd frontend
pnpm install            # 按 pnpm-lock.yaml 安装依赖
pnpm build              # 类型检查 + 构建 → dist/AI-01.html
pnpm dev                # 本地开发服务器（热更新）
```

```sh
pnpm typecheck          # tsc --noEmit
pnpm test:unit          # 单元测试（129 项）
pnpm check              # 整页浏览器回归（320 条；需本机 Chrome，截图写到 .shots/，已忽略）
```

- `pnpm build` 先跑 `typecheck`，再用 Vite 把页面打成单个离线 HTML：`frontend/dist/AI-01.html`（内联字体、图片、公式与 KaTeX 样式、`trace.json`）。产物按系列命名：`--mode lesson01` → `AI-01.html`，以后的 `--mode lesson02` → `AI-02.html`；`.gitignore` 只放行 `dist/AI-*.html`。
- `pnpm check` 用文件协议直接打开 `dist/AI-01.html` 校验结构、演示、公式、回放、三维视图与窄屏；不启动服务器。也可指定 HTML：`node scripts/check.mjs dist/AI-01.html`。
- 只构建单节做预览：`AI_LEARNING_HARNESS=<id> pnpm exec vite build --mode harness`（PowerShell 用 `$env:AI_LEARNING_HARNESS='<id>'`；产物在 `dist-harness/harness/<id>.html`，见 `frontend/src/scenes/lesson01/README.md`）。

## 配套 Python：环境、MNIST、录制与校验

```sh
cd courseware
uv sync                                  # 按 pyproject.toml / uv.lock 建 .venv（只装 numpy）
uv run python scripts/check_trace.py     # 校验已提交的 trace.json（不依赖 MNIST 数据）
```

MNIST 数据需要**手动下载**，放到 `courseware/data/`（约 11 MB，不纳入版本库）：

| 文件名 |
|---|
| `train-images-idx3-ubyte.gz` |
| `train-labels-idx1-ubyte.gz` |
| `t10k-images-idx3-ubyte.gz` |
| `t10k-labels-idx1-ubyte.gz` |

来源：<https://ossci-datasets.s3.amazonaws.com/mnist/>（与 <https://storage.googleapis.com/cvdf-datasets/mnist/> 逐字节一致；详见 `courseware/README.md` 的“数据”一节）。`data.py` 只读本地文件，不联网下载。

有数据之后可以重录（可选，约 1 分钟）：

```sh
uv run python scripts/record_trace.py    # 训练 6 轮，重写 ../frontend/src/scenes/lesson01/mnist/trace.json
uv run python scripts/check_trace.py     # 有数据时额外核对样本像素与末张快照的测试准确率（> 90%）
cd ../frontend && pnpm build             # trace.json 变了要重新构建页面
```

- 已提交的 `trace.json` 就是页面使用的版本；重录是可选步骤（随机种子与每轮样本顺序固定，同一环境下逐字节可复现；不同 Python/numpy 版本可能有极少数数值舍入差异，重录后请跑 `check_trace.py` 并看 `git diff`）。
- 页面里的源码块直接展示 `courseware/src/mlp.py` 与 `courseware/src/data.py`（构建时读取这两份真实文件），改它们之后需要重新 `pnpm build`。

## 数据与产物说明

- 仓库只提交必要文件：前端源码、`pnpm-lock.yaml`、`uv.lock`、讲义与演示设计、`trace.json`，以及构建好的 `frontend/dist/AI-01.html`。
- 不纳入版本库（见 `.gitignore`）：`node_modules/`、`.venv/`、`.cache/`、`.pnpm-store/`、`frontend/.shots/`、`frontend/dist-harness*/`、`courseware/data/`、`__pycache__/`。
- 图像素材与出处见 `frontend/src/assets/CREDITS.md`。
