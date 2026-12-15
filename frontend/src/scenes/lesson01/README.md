# 场景实现约定

页面按 7 节（场景）组织，每节一个目录：`src/scenes/lesson01/<id>/`。
参考实现是 `src/scenes/lesson01/neuron/`（单神经元与/或演示）。

## 1. 目录与共享层

一个场景目录里可以有：

- `scene.tsx`：导出 `<id>Scene`（`Scene<H>` 类型），文件必须存在且导出名固定——页面入口和预览入口都按这个名字引用。
- `content.md`：文案，按 `<!-- @name -->` 分段；`import content from './content.md'` 得到 `Record<string, string>`（构建期渲染：公式走 KaTeX）。正文里可用 `<div data-step-figure></div>` 占位插入图示；`scene.tsx` 的 `Step.figure` 放单图，`Step.figures` 可放多张图，按占位顺序与正文交替渲染；没有占位时排在正文后。`Step.outro` 是演示之后的收尾（HTML，显示在演示下方，用来引出下一步，如第 2 节第一步的引语）。
- `Scene.steps` 可以为空（小结）：此时整节只有标题 + `Scene.summary`（可直接放 `intro + parts + recap` 的 HTML 拼接，表格与收尾段都跟在简介后），不渲染步骤块。`Scene` 的 `summary` 因此既是简介，也是无步骤章节的章节级内容。
- `demo.tsx`：交互演示，通过 `forwardRef` 暴露 `DemoHandle`（`reset/next/prev/auto/stop/state/line/lines`）以及场景自己的方法。
- 图示、纯逻辑、单元测试（`*.test.mjs`）等，按需。

共享层：`src/App.tsx`、`src/ui/*`、`src/engine/*`、`src/playback/*`、`src/charts/*`、`src/lessons/lesson01.tsx`、`src/scenes/lesson01/figures.tsx`、`src/index.css`、`vite.config.ts`、`scripts/check.mjs`；场景只在自己的目录里扩展，需要新的共享能力时优先放进共享层。
共享层已支持：`Lesson.series`（系列名，供侧栏品牌第一行、品牌链接 aria-label 与 tooltip 共用；`lesson01` 为「从神经元到大模型」，`Lesson.title` 仍是本讲标题「神经网络怎么学会认数字」）；`Step.figures` 多图、`Step.outro`（演示下方收尾引语）、`Step.after`（演示之后的 React 内容，例如 MNIST 回放步骤下方的源码 Tabs + CodeBlock，渲染在演示之后、`outro` 之前）；以及无步骤章节——`Scene.steps` 可为空，`SceneSection` 把无步骤章节的 `<section>` 作为滚动侦测块（`data-scene`、`data-step="0"`，有步骤的章节不加，避免重复），`App.tsx`/页头在 `stepCount === 0` 时只显示「第 N / 7 节」与单个章节面包屑，`Timeline` 不渲染步数/展开箭头/步骤子项，`#chapter-summary` 可作为锚点与 hash 直接定位。全篇共 **7 节 13 步**（小结无步骤）。
页面最底部（`ResizableContent` 内的最后一项、第 7 节小结之后）是 `data-page-footer` 页脚：官方 `Separator`（`data-page-footer-separator`）+「Designed by SeanX & Implemented by」+ 官方 `Badge`（默认变体配色：`bg-primary` + `text-primary-foreground`，不加主题色覆盖；`data-footer-model`；文字 `DeepSeek-V4.1-Flash-1214`）。无链接、随正文滚动、不固定在视口；不参与滚动侦测（`[data-scene][data-step]` 只匹配章节块）。最后一节不加 `mb-24`，页脚用 `mt-10 sm:mt-12` 与 `-mb-4 sm:-mb-8` 抵消正文列底部 padding（`#lesson-content` 不再追加 padding-bottom），使小结末段 → 页脚约 40–56px、页脚 → 滚动区底约 16–24px。

`figures.tsx` 里已有的图示可以直接引用（只读）：`NeuronFigure`、`XorFigure`、`MarkIFigure`、`BackpropFigure`、`DigitsFigure`、`PartsFigure`。

## 2. 构建、预览与验证

整页构建与回归在 `frontend/` 下执行（环境准备见根 `README.md`）：

```sh
pnpm build           # 类型检查 + 构建单文件页面 dist/AI-01.html（--mode lesson01 → AI-01.html；以后 lesson02 → AI-02.html）
pnpm typecheck       # tsc --noEmit（覆盖 src 与 vite.config.ts）
pnpm test:unit       # 单元测试
pnpm check           # 整页浏览器回归（需本机 Chrome；截图写到 .shots/）
```

单场景隔离预览（只构建一节，互不干扰；`<id>` 为场景 id：neuron / perceptron / hidden / descent / backprop / mnist）：

```powershell
# 在 frontend/ 下；<id> 是场景 id（neuron / perceptron / hidden / descent / backprop / mnist）
$env:AI_LEARNING_HARNESS='<id>'
pnpm exec vite build --mode harness        # 产物：dist-harness/harness/<id>.html
```

场景自己的 `*.test.mjs` 也可以单独跑：`node --test --test-isolation=none src/scenes/lesson01/<id>/<name>.test.mjs`（Node 26 可直接导入 `.ts`）。浏览器验证用 `playwright` 的 Chrome 通道，直接以文件协议打开 `dist/` 或 `dist-harness/harness/` 下的 HTML；整页回归的断言都在 `scripts/check.mjs`。

## 3. 文案与记号

- 教科书体例：陈述准确、句子简短，先给动机或问题、再给机制；用具体例子和反差，不堆套话、不写限定单次分享范围的表述，不写每节时长。
- 人名格式：中文全名（英文全名）+ 一句背景。历史节点用步骤的 `era` 字段标年份，按时间顺序出现。
- 单神经元演示和感知机演示（逻辑与、逻辑或、感知机与 Mark I）：输入 $x_1$、$x_2$，输出 $y$，权重 $w_1$、$w_2$，偏置权重 $w_0$（画成神经元自带的旋钮），目标 $t$。画布上 `biasNode: false`、`weightNames: 'from'`、`unitLabels: [['y']]`。
- 神经元按输出符号命名，按层分字母：
  - 单神经元（第 1、2、4 节）：输入 $x_1$、$x_2$（第 $i$ 个记作 $x_i$），输出 $y$，目标 $t$，权重 $w_1$、$w_2$（记作 $w_i$），偏置 $w_0$，加权和 $in$；第 4 节偏置固定 $w_0=-1.5$（不更新），只更新 $w_1$、$w_2$，修正量记作 $\Delta w_i$（$i=1,2$）。
  - 三层网络（隐藏表示、反向传播、MNIST）：输入 $a_i$、隐藏神经元 $a_j$、输出神经元 $a_k$，下标写"层字母 = 序号"：$a_{i=1}$、$a_{j=1}$、$a_{k=1}$；权重 $w_{i=1,j=1}$、$w_{j=1,k}$、偏置 $w_{i=0,j=1}$、$w_{j=0,k=1}$（出发层的字母后面写 0），加权和 $in_{j=1}$、$in_k$。
  - 下标里的逗号不能省。
- 画布的 `unitLabels`、`inputLabels` 直接写数学写法（如 `'a_{j=1}'`、`'a_k'`、`'a_{i=1}'`）；单层网络用 `'x₁'`、`'x₂'`、`'y'`。引擎会取其中的编号拼权重名（`unitIndexOf`）；带 Unicode 下标的输入（`'a₁'`、`'x₁'`）仍按序号。
- 记号按出现顺序引入，不提前使用没解释过的符号。画布标签、表格表头、坐标轴标记和正文、公式保持一致。
- 全篇目标统一记作 $t$（多输出时 $t_k$）。输出符号分两套：单神经元（第 1、2、4 节）输出记作 $y$；三层/多层（第 3、5、6 节）神经元输出记作 $a_i$、$a_j$、$a_k$。两套输出记号各自在所在节开头定义，不混用；第 5 节起输出用 $a_k$，目标仍用 $t_k$。
- 第 4 节（单神经元，平方误差与梯度下降）：样本编号记作 $s$，上标 $(s)$ 标出第 $s$ 个样本的量（$t_s$、$y^{(s)}$、$in^{(s)}$）；$i$ 是输入下标（$i=1,2$），$w_i$ 是输入权重，$w_0$ 是固定偏置（$-1.5$），输出 $y$，目标 $t$，加权和 $in$，修正量 $\Delta w_i$（$i=1,2$）。第 3、5、6 节（三层网络）用 $i/j/k$ 分层：输入 $a_i$、隐藏 $a_j$、输出 $a_k$；$k$ 是输出神经元下标，不兼作样本下标；求和下标第一次出现时写清范围和含义。
- 修正误差与修正量：激活函数始终记作 $g$。神经元的修正误差记作 $\Delta$（$\Delta=-\partial E/\partial in$）；权重的修正量（修正方向）记作 $\Delta w$，更新一律写成 $w\leftarrow w+\text{学习率}\times\Delta w$。第 2 节：$\Delta w_i=(t-y)x_i$、$w_i\leftarrow w_i+\eta\,\Delta w_i$（$i=0,1,2$）；第 4 节（单神经元）：$\Delta w_i=-\partial E/\partial w_i$、$w_i\leftarrow w_i+\eta\,\Delta w_i$（$i=1,2$；偏置 $w_0=-1.5$ 固定，$\Delta w_0=0$）；第 5 节：$\Delta w_{j,k}=\Delta_k a_j$、$\Delta w_{i,j}=\Delta_j a_i$、$w\leftarrow w+\alpha\,\Delta w$（偏置 $\Delta w_{j=0,k}=\Delta_k$、$\Delta w_{i=0,j}=\Delta_j$）。代码里权重的修正量写 `dW`；偏置的修正量在引擎与 MNIST 写 `db`，第 5 节代码面板写 `dW_0j`/`dW_0k`；激活函数只记作 $g$，不要再用 $g$ 表示修正量。
- 逐元素相乘（Hadamard 积）：两个同长度向量的对应分量各自相乘；与矩阵乘 `·`/`@`、外积 `np.outer` 区分。页面不再使用 $\odot$（第 6 节源码用 `*`，反向的说明写“逐元素相乘”）；讲义里记作 $\odot$。
- 正文只写原理与计算，不描述画布、卡片、按钮的样子，也不写"点击哪里/拖动哪个"之类的操作说明；交互提示放在演示提示行、画布 `aria-label` 或控件上。
- 公式用 `$…$` / `$$…$$`。代码不再写成三反引号：页面上的代码统一用官方 Code Block（`components/ui/code-block.tsx` + `ui/CodePanel.tsx`），源码用 `?raw` 导入真实文件或写成字符串。
- 推导格式：第 5 节反向传播按教科书式展开到权重（损失 → 激活值 → $g(in)$ → 加权和 → 权重），每个中间导数都写出来，不跳步、不写“代入”；推导的等号链每一步一行（一个等号一行）；定义/恒等式可在同一行写几个等号（如 $E=\tfrac12\sum_k(t_k-a_k)^2=\sum_k E_k$）；并列定义式可以并排（如每层的 $in_j=\sum_i w_{i,j}a_i,\ a_j=g(in_j)$ 写在同一行、两层共两行）；用到的法则（链式法则、加法法则等）以 `\text{…}` 写在推导行右侧（只写在 `aligned` 环境内）；和式里省略偏置（偏置按“输入恒为 1”口径单列）；推导前不写带箭头的展开路径。
- 第 4 节叙事与主图：4.1 依次是规则/修正量/更新、损失曲线段 + 一维损失图（`DescentFigure`）、sigmoid 引入 + $g(z)$ + 函数图像（`SigmoidFigure`），不在这里推导数；sigmoid 的三行求导（链式法则）放在 4.2 LMS 的 $E$ 定义之后。4.2 主图默认二维等高线（`ContourPlot`，固定偏置 $w_0=-1.5$）；右下角「三维」按钮（与输入空间卡片 `ViewSwitch` 同款，带 `data-loss-3d-switch`）切到三维损失曲面（`LossSurface3D`：固定偏置下的 $E(w_1,w_2)$、与二维同 level 的曲面等高线、下山轨迹、起点、当前点、谷底 (1,1)；E 轴约 1.1、纵向放大约 1.6 倍；图内左下角操作提示，可拖动旋转、Ctrl/⌘ + 滚轮缩放、双击复位；图例随视角切换；默认仍是二维，最大化卡片不影响主图）。
- 第 6 节 MNIST 回放：`trace.json` 是 100 张完整权重快照（每步 `epoch`/`step`/`loss`/`acc`/`sample` + `W`/`b`/`scale`；第 1 步到 36 万步；无 `code`/`lineVars`/`checkpoints`）。`mnist/data.ts` 的 `REPLAY=100`、`LAST_REPLAY=99` 直接对应 100 张快照；`SNAPSHOTS` 是惰性集合（`SNAPSHOTS.at(i)` 只解码当前快照并缓存），不要初始化时解码全部。`REPLAY_LOSS_SMOOTH` 是 100 张快照训练损失的 11 点滑动平均（`LOSS_WINDOW=11`），读数卡「本步训练损失」用原始 `loss`；`REPLAY_STEPS/EPOCH/ACC` 直接取对应快照。界面状态行「快照 k / 100 · 轮次 e · 累计准确率 a」（1-based）、滑块「快照」（内部 0–99；右侧读数 `min-w-[4.5rem] shrink-0 whitespace-nowrap` 固定单行，空间不足先压缩滑块）、曲线横轴 1/26/51/76/100、读数卡 `data-card-readout` 钩子为 `snapshot`/`step`/`epoch`/`acc`/`train-loss`/`sample-loss`/`predict`。播放/暂停、重置、滑块 seek 由 `replay.ts` 的 `TraceReplay` 管理（固定 600ms 一张，无逐行/速度/下一快照/代码面板）；`TraceCode.tsx`/`CodeBrowser.tsx` 已删除，回放步骤源码由 `SourceCode.tsx` 通过 `scene.tsx` 的 `Step.after` 挂在演示下方（官方 Tabs + CodeBlock，`mlp.py` 118 行、`data.py` 82 行，`train_step` 8 行静态高亮）；第 6 节只有 2 步（历史、回放）。一次前向里的第一层权重图（`WeightGrid`，245×121）用 `WeightZoom` 包成 `HoverCard` 触发区（原生 `button`，`cursor-zoom-in`，无可见按钮外观），悬停/键盘聚焦弹出 `HoverCardContent` 中的 2 倍放大版（`variant="zoom"`，490×242，同一份绘制逻辑/配色/当前快照）；弹出层 Portal 内挂 `data-weight-zoom`/`data-weight-snapshot`，放大画布挂 `data-weight-zoom-canvas`，触发区挂 `data-weight-zoom-trigger`；`--pos`/`--neg`/`--panel` 走主题 token。

## 4. 引擎速查

`src/engine/knobnet.ts` — 旋钮网络画布 `KnobNet`：

- 构造：`new KnobNet(canvas, { width, height, top, bottom, sizes, activation: 'step' | 'sigmoid', biasNode, biasIds, biasKnobOffset, inputLabels, unitLabels, unitRadius, clickInputs, loss, lossMax, trackUnit, onTrackUnit, onWeights, onInput, showWeights, showUnitIn, inLabel })`。
  `sizes` 是 `[输入数, 隐藏…, 输出数]`；默认每个神经元自带偏置旋钮（画在神经元左上角），`biasNode: true` 时改成画一个假输入节点（标签由 `biasLabel` 指定，各演示都不再用）。偏置的编号由 `biasIds` 按层给（索引与 units 的第一维相同，三层网络里隐藏层 `'i=0'`、输出层 `'j=0'`），单层网络用 `biasId` 或默认的 `'0'`。`showUnitIn: false` 时不画加权和读数；单神经元可用 `inLabel: 'in'` 把读数标签改成 `in`（默认按神经元编号写成 `in_{…}`）。
- 显示：`setWeights(W, b)`、`setInputs(x)`、`showLive(snap)`（直接显示结果）、`showPending()`（清空为"尚未执行"）。
- 读写：`readWeights()` → `{ W, b }`；`snapshot()` / `restore(frame)` 成对使用，`NetState` 同时保存语义值和显示值。
- 动画段（每段对应一行代码，返回 `Phase[]`）：`phasesInput(snap)`、`phasesSum(l, snap)`、`phasesAct(l, snap)`、`phasesLoss(snap)`、`phasesDelta(l, snap)`、`phasesProp(l, snap)`（修正误差反向回流）。
  `snap` 的形状是 `{ x, in, a, delta?, err?, W?, b?, loss? }`。
- 其它：`anim`（`src/engine/anim.ts` 的串行动画）、`setPalette(readPalette())`（主题变化时调用）、`destroy()`。

`src/engine/models.ts` — 手写数学：`forward(p, x, act)`、`backward(p, cache, t, dact)`、`update(p, grads, lr)`、`loss(a, t)`、`sigmoid`、`step`、`dSigmoid`、`initParams(sizes, rng, scale)`、`rng(seed)`。
`Params` 是 `{ sizes, W: Float64Array[], b: Float64Array[] }`，`W[l]` 按行存（第 o 行是到第 o 个神经元的权重）。
约定：统一用半平方损失 $E=\tfrac12\sum_k(a_k-t_k)^2$；`backward` 返回的 `dW`/`db` 是权重的修正量（修正方向），参数以 `+= lr * 修正量` 更新。

`src/playback/PlaybackController.ts` — 统一的播放控制器（`PlaybackController<Frame>`，选项：`driver`、`total`、`prepare`、`capture`、`restore`、`phases(line)`、`onChange`）。
参考 `neuron/demo.tsx` 里它和 `KnobNet` 的接线方式。演示不要自己写异步播放循环。

`src/engine/mathtext.ts` — 画布上的数学文本：`drawMath(ctx, src, x, y, size, color, align?, weight?)`（y 是基线）、`measureMath`、`texOf(label)`（把 `a₁`、`a₀ = 1` 这类 Unicode 下标标签转成数学写法）。
画布上所有符号都用它排版，不要用 `ctx.fillText` 直接写带下标的字符串。

`src/charts/ActivationPlot.ts` — function-plot 适配层（单实例；输入变化只更新点，尺寸/主题/范围变化才重建坐标轴）；`activationValue(kind, z)`。
参考 `neuron/ActivationPanel.tsx`（常驻的激活函数卡片）和 `neuron/InputSpacePlot.tsx`（输入空间图）。

`src/charts/Surface3D.tsx` — 输入空间的三维视图（`Surface3D`）和卡片右下角的视图开关（`ViewSwitch`）。属性：`kind`（`'step'` 时 `value` 返回加权和，画成底面、崖壁、平台；`'smooth'` 时 `value` 返回函数值，画成连续曲面）、`value`、`points`、`lo`、`hi`、`n`、`labels`（两条横轴的数学写法，默认 `a_{1}`、`a_{2}`）、`ariaLabel`（读屏说明；不传时用默认的 a₁、a₂，各场景按自己的轴记号传入）。样本点按**目标值**编码：点在高度 0/1 上（`target`），目标 1 实心、目标 0 空心，红圈表示当前输出与目标不符，前景色虚线圈表示当前样本；点叠在曲面上方绘制。**只有 `kind === 'smooth'`（第 4 节梯度下降的 sigmoid 输入空间）**叠加**函数值 = 0.5 的水平平面**与**曲面与它的交线**（`surfaceGeometry.boundarySegment`，只处理 smooth；交线就是二维分界线），平面画在曲面之后、样本点之前，aria-label 说明这一关系，根元素带 `data-surface-plane="0.5"` / `data-plane-height="0.5"` / `data-surface-boundary` / `data-boundary-endpoints` 钩子（SVG 视图另有 `data-plane-fill`、`data-boundary-line` 元素），z 轴 0.5 刻度与平面标签强调，3D 图例追加「函数值 = 0.5 平面」。**`kind === 'step'`（第 1/2/3 节）不画平面、不画交线、不画平面标签**，z=0.5 刻度不强调，aria 用基础文案，根元素不挂上述 `data-*` 钩子；图例不传 `plane`。第 4 节输入空间也默认二维，所有输入空间卡片默认都是 2D。
浏览器有 WebGL 时用 three.js 渲染（`Surface3DCanvas.tsx`，可拖动旋转、Ctrl + 滚轮缩放、双击复位），否则回退到静态 SVG。几何在 `surfaceGeometry.ts`，两种渲染共用；0.5 平面/交线只在 smooth 的两条路径里绘制，step 在 WebGL 里隐藏平面对象、在 SVG 里不渲染，并清掉相关 `data-*`。
**绘图缓冲与降级**：`surfaceGeometry.surfacePixelRatio(cssW, cssH, dpr, software)` 是纯函数（`surface.test.mjs` 覆盖）：普通卡片 `min(dpr, 2)`；放大时按 `MAX_SURFACE_BUFFER_PIXELS=2_000_000` 与 `MAX_SURFACE_BUFFER_SIDE=1600` 双预算收敛，向下取 3 位小数；非法/极小尺寸兜底 1；软件渲染封顶 1×（极大 CSS 尺寸时硬上限优先，可低于 1×）。`Surface3DCanvas.resize()` 每次重算 ratio（尺寸+ratio 未变则直接返回），先 `renderer.setPixelRatio` 再 `renderer.setSize(w,h,false)`；`ResizeObserver`/window resize 经 rAF 合并；最大化 + 高分屏时 1168×1053 → 约 1.28×（缓冲 ≤2.0MP，原 4.92MP），772×657 → 约 1.99× ≈2.0MP；硬件路径 `powerPreference: 'high-performance'`，软件路径不设。创建渲染器前用一次性 canvas 探测 `UNMASKED_RENDERER_WEBGL`（`isSoftwareRenderer` 匹配 SwiftShader/llvmpipe/softpipe/software/SWANGLE/lavapipe/swrast/Basic Render Driver，探测后立即 `loseContext`），软件渲染时 `antialias:false`、像素比封顶 1×，canvas 挂 `data-surface-software="true"`。canvas 始终暴露 `data-surface-pixel-ratio`（两位小数）、`data-surface-buffer-pixels`（`width*height`）与 `data-surface-distance`（相机距离 ÷ 默认取景距离：1.00 默认视角、0.55 最近档位）供断言/调试。**渲染循环**：`requestFrame` 标脏并排帧、`scheduleFrame` 只排帧；`frame` 里 `controls.update()` 触发的 `change` 事件（经 `requestFrame`）与阻尼续帧（`if (moved)`）共用 `scheduleFrame`，每帧最多一个待执行 rAF 回调——旧实现两处各排一帧，拖拽/阻尼时待执行回调指数增长，最大缩放（曲面铺满画布、渲染最贵）下拖拽旋转会把页面拖死；`surface-3d-zoom-no-runaway` 断言最大缩放拖拽 + 阻尼期间排帧数有界、停稳后不再排帧。`webglcontextlost`：`preventDefault` + 取消 rAF + 标记丢失 + 回退 `Surface3DSvg`；`webglcontextrestored` 清理状态；创建后 `isContextLost()` 也回退；`dispose` 移除 context/window 监听；丢失状态下 `requestFrame`/`frame`/`draw`/`update`/`resize` 均不再渲染。

## 5. UI 组件

用 shadcn/ui（Base UI 内核）组件，源码在 `src/components/ui/`，用 `@/components/ui/<名字>` 引入：
`button`、`button-group`、`card`、`table`、`badge`、`tooltip`、`hover-card`、`dialog`、`separator`、`slider`、`scroll-area`、`tabs`、`collapsible`、`alert`。
代码块统一走官方 Code Block（`components/ui/code-block.tsx`）与 `ui/CodePanel.tsx`：文件头、复制按钮、行号、shiki 高亮都在组件里；演示的当前行用 `CodeBlockLine` 的 `highlighted` 变体标出（底色是 `--pos` 的浅底 `bg-pos/15`）。**语法高亮配色用 shadcn/ui 官方 Code Block 原版**：`lib/highlighter.tsx` 直接加载 shiki 的 `github-light` / `github-dark`（本地主题、无 CDN，深/浅色随 `.dark` 自动切换）；不再自定义 token 颜色，`lib/code-theme.ts` 已删除。容器背景/边框、行号、复制按钮、当前行 `bg-pos/15` 仍走页面主题。MNIST 回放步骤的源码块用官方 `Tabs` + `TabsList`/`TabsTrigger` + `TabsContent` 包住官方 `CodeBlock`（`SourceCode.tsx`；`CodeBlockHeader` 文件名 + `CodeBlockCopyButton value=全文`，`CodeBlockContent lineNumbers`，代码区 `max-h-[34rem]`；默认 `mlp.py`，`train_step` 8 行用 `CodeBlockLine` 的 `highlighted` 变体；`data.py` 无高亮），没有外层 Card/标题/描述/footer，不用 File Tree；挂 `data-source-tabs`/`data-source-tab`/`data-code-block="source"`/`data-code-file`；`data.py` 从本地 `data/` 读取，不联网。单文件离线时 shiki 的 JavaScript 引擎与 github 主题随 bundle 打包，不访问 CDN。
语义色已映射到本项目配色（`background/foreground/card/popover/primary/secondary/muted-foreground/destructive/border/input/ring`），圆角刻度与 Tailwind 默认一致。
用法提示：`Button` 的 `variant`（default/outline/secondary/ghost/destructive/link）与 `size`（default/xs/sm/lg/icon/icon-xs/icon-sm/icon-lg）；
`HoverCard` 是官方 Base UI PreviewCard（`HoverCard`/`HoverCardTrigger`/`HoverCardContent`，不需要 Provider）：触发元素用 `render={<button type="button" … />}` 组合，悬停与键盘聚焦都能打开；打开/关闭延迟在 `HoverCardTrigger` 上设 `delay`/`closeDelay`（默认 600/300ms，本页权重放大用 150/120ms）；`HoverCardContent` 渲染在 Portal，默认 `w-64 p-4`，本页用 `w-auto max-w-[calc(100vw-1rem)] p-3` 覆盖，画布用 `w-[490px] max-w-full` 在窄屏等比缩小。当前只有 MNIST 第一层权重图（`WeightZoom`）使用它。
`Card`/`CardHeader`/`CardTitle`/`CardDescription`/`CardContent`/`CardFooter`；`Table`/`TableHeader`/`TableBody`/`TableRow`/`TableHead`/`TableCell`/`TableCaption`；
`Slider` 直接传 `value/onValueChange/min/max/step`；`Tooltip` 需要 `TooltipProvider` 包住使用处。
`Separator`（水平，`data-slot="separator"`）与 `Badge`（默认变体）用于页脚：`[data-page-footer-separator]` 撑满正文列宽；`Badge` 用官方默认变体配色（`bg-primary` + `text-primary-foreground`，不加主题色覆盖；`data-footer-model`）包住型号文字。页面标题 `index.html` 的 `<title>` 为系列名「从神经元到大模型」，`Lesson.series` 只供品牌/tooltip，`Lesson.title` 是本讲标题。
配色约定：本项目的 `--color-muted` 是**次要文字色**（`text-muted`），而 shadcn 组件把 `bg-muted` 当浅底色用；所以 `src/components/ui/` 里的 `bg-muted` 已统一换成 `bg-soft`（本项目的次要底色），`text-muted-foreground` 映射到本项目的次要文字色。场景里不要再用 `bg-muted` 当底色，需要浅底用 `bg-soft` 或 `bg-panel`。

## 6. 视觉

- 主题变量（`src/index.css`）：`--bg --panel --soft --line --fg --muted --accent --pos --neg --target --lit`；画布和图表读 `--k-*`（目标值用 `--k-target`）。默认深色主题，组件要能在两种主题下都清晰。
- 视觉语言：输入是 0/1 开关；连线代表权重，只有权重有旋钮；神经元是圆形，左半边是激活函数示意图形、圆点标出当前加权和，右半边显示输出；固定值节点（如 $a_0=1$）画成标签。
- 演示区布局沿用 `neuron/demo.tsx`：顶部一行控件（预设按钮 + 图标播放按钮），画布在上，下方卡片并排（栏宽不足时换行），卡片等大正方形。
- 传递信号的圆点颜色全程不变，只有大小随加权变化。
