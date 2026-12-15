// 文件协议下验证最终单HTML：结构、播放、公式、调宽、时间轴、键盘与窄屏。
// 运行 pnpm check；使用本机Chrome，不启动服务器。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
// 三维视图回退到 SVG 时，用与画面相同的投影公式核对点的高度（Node 26 可直接导入项目里的 .ts）。
import { MAX_SURFACE_BUFFER_PIXELS, MAX_SURFACE_BUFFER_SIDE, isSoftwareRenderer, project } from '../src/charts/surfaceGeometry.ts'
import { registerHooks } from 'node:module'
// 反向传播的逐样本断言：直接用场景的纯逻辑模块和代码面板源码核对页面读数（Node 26 可直接导入 .ts）。
import { forward as bpForward, loss as bpLoss, sigmoid as bpSigmoid } from '../src/engine/models.ts'
import { BACKPROP_CODE } from '../src/scenes/lesson01/backprop/code.ts'
const bpModelURL = new URL('../src/scenes/lesson01/backprop/model.ts', import.meta.url).href
const bpHooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === bpModelURL && specifier === '../../../engine/models') {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const { DEFAULT_SAMPLE: BP_DEFAULT_SAMPLE, INITIAL: BP_INITIAL, LINES: BP_LINES, SAMPLES: BP_SAMPLES, stepSnapshot: bpStepSnapshot } = await import(bpModelURL)
bpHooks.deregister()

const root = path.resolve(import.meta.dirname, '..')
const html = path.resolve(root, process.argv[2] ?? 'dist/AI-01.html')
const url = pathToFileURL(html).href
const out = path.join(root, '.shots')
mkdirSync(out, { recursive: true })
const report = { html: path.relative(root, html), checks: {}, console: [], errors: [], requests: [] }
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
page.on('console', message => {
  report.console.push({ type: message.type(), text: message.text() })
  if (message.type() === 'error') report.errors.push(`console: ${message.text()}`)
})
page.on('pageerror', error => report.errors.push(String(error)))
page.on('request', request => {
  const target = request.url()
  if (!target.startsWith('data:') && !target.startsWith('blob:') && target.split('#')[0] !== url) report.requests.push(target)
})

const check = (name, value, detail) => {
  report.checks[name] = value ? true : { failed: detail ?? false }
  // CHECK_KEEP_GOING=1 时只记录不中断，方便一次看全所有失败项（集成阶段用）。
  if (!value && process.env.CHECK_KEEP_GOING) return
  assert.ok(value, `${name}: ${JSON.stringify(detail ?? value)}`)
}
const near = (value, expected, tolerance) => Math.abs(value - expected) <= tolerance
/**
 * 整页的步骤顺序（时间轴顺序）：一个神经元、感知机（1958 学习与 Mark I → 1969 异或）、隐藏层（含隐藏表示演示）、
 * 平方误差与梯度下降、反向传播、MNIST 上的 MLP；小结没有步骤，不在此表。
 */
const STEPS = [
  'step-neuron-mcculloch', 'step-neuron-andor',
  'step-perceptron-rule', 'step-perceptron-book',
  'step-hidden-hidden-layer', 'step-hidden-why', 'step-hidden-repr',
  'step-descent-loss', 'step-descent-lms',
  'step-backprop-stuck', 'step-backprop-bp',
  'step-mnist-history', 'step-mnist-replay',
]
const CHAPTERS = 7
const TOTAL = STEPS.length
/** 滚动侦测块数：TOTAL 个步骤块 + 无步骤的小结章节块（section[data-step="0"]）。 */
const BLOCKS = TOTAL + 1
/** 侧栏内容里的链接数：每个步骤一个 + 每节一个章节链接（章节可多开，收起态链接仍常驻 DOM）。 */
const NAV_LINKS = TOTAL + CHAPTERS
/** 每章行首数字方块的文字：章节序号 1–7（顺序与 lesson.scenes 一致）。 */
const CHAPTER_NUMBERS = Array.from({ length: CHAPTERS }, (_, i) => String(i + 1))
/** 带 KnobNet 画布的演示步骤：每个演示至多一个神经元画布。 */
const CANVAS_STEPS = ['step-neuron-andor', 'step-perceptron-rule', 'step-perceptron-book', 'step-hidden-repr', 'step-backprop-bp', 'step-descent-lms']
/** 输入空间卡片可能再带一张三维视图画布的步骤。 */
const SURFACE_STEPS = ['step-descent-lms']
/** MNIST 回放演示的画布数：10 张测试样本缩略图 + 第一层权重网格。 */
const MNIST_CANVASES = 11
const demo = page.locator('#step-neuron-andor')
const button = name => demo.getByRole('button', { name, exact: true })
const net = (fn, arg) => demo.locator('canvas').evaluate(fn, arg)
/** 等前向计算动画播完。 */
const settled = () => page.waitForFunction(() => {
  const canvas = document.querySelector('#step-neuron-andor canvas')
  return !!canvas && !canvas.__net.anim.busy
})
/**
 * 左侧目录已经是官方 shadcn Sidebar：断言只用 data-slot / data-active / data-* 这些稳定钩子，
 * 不依赖具体的 Tailwind 类名。桌面端展开 16rem、收起 3rem，移动端是固定抽屉。
 * 结构对齐官方 block sidebar-08：品牌条 / Collapsible 章节（可多开、每章数字方块）/ 菜单行页脚 / 页面顶栏面包屑。
 */
const SIDEBAR_EXPANDED = 256
const SIDEBAR_COLLAPSED = 48
const gap = () => page.locator('[data-slot="sidebar-gap"]')
/** 桌面端折叠/展开用正文顶栏的触发器（侧栏页脚只剩主题行）；移动端也用它打开抽屉。 */
const sidebarTrigger = page.locator('[data-page-sidebar-trigger]')
const mobileTrigger = page.locator('[data-mobile-sidebar-trigger]')
const sidebarOpen = async () => ((await gap().boundingBox())?.width ?? 0) > 100
const settleSidebar = (width) => page.waitForFunction((target) => {
  const el = document.querySelector('[data-slot="sidebar-gap"]')
  return !!el && Math.abs(el.getBoundingClientRect().width - target) < 1
}, width)
/** 桌面端展开/收起，等宽度过渡停稳。 */
const setSidebar = async (open) => {
  if (await sidebarOpen() === open) return
  await sidebarTrigger.click()
  await settleSidebar(open ? SIDEBAR_EXPANDED : SIDEBAR_COLLAPSED)
}
/** 当前可见的 Tooltip 浮层文案（官方 TooltipContent 的 data-slot）；没有可见浮层时为空数组。 */
const visibleTooltips = () => page.evaluate(() => [...document.querySelectorAll('[data-slot="tooltip-content"]')]
  .filter((el) => !el.hidden && el.getClientRects().length > 0)
  .map((el) => el.innerText.trim()))
/** 等某条 Tooltip 浮层可见且文案等于 expected。 */
const waitTooltip = (expected) => page.waitForFunction((text) => {
  const popup = [...document.querySelectorAll('[data-slot="tooltip-content"]')]
    .find((el) => !el.hidden && el.getClientRects().length > 0)
  return popup?.innerText.trim() === text
}, expected)
/** 量一条已打开的 Tooltip 与触发元素的位置：官方收起态是 side="right"、align="center"。 */
const tooltipBox = (selector, expected) => page.evaluate(([sel, text]) => {
  const trigger = document.querySelector(sel)
  const popup = [...document.querySelectorAll('[data-slot="tooltip-content"]')]
    .find((el) => !el.hidden && el.getClientRects().length > 0 && el.innerText.trim() === text)
  if (!trigger || !popup) return null
  const t = trigger.getBoundingClientRect()
  const p = popup.getBoundingClientRect()
  return {
    text: popup.innerText.trim(),
    side: p.left >= t.right ? 'right' : p.right <= t.left ? 'left' : 'overlap',
    gap: +(p.left - t.right).toFixed(1),
    dy: +((p.top + p.height / 2) - (t.top + t.height / 2)).toFixed(1),
    trigger: trigger.tagName,
  }
}, [selector, expected])
/** 等所有 Tooltip 浮层都不再可见（收起或隐藏）。 */
const waitNoVisibleTooltip = () => page.waitForFunction(() => [...document.querySelectorAll('[data-slot="tooltip-content"]')]
  .every((el) => el.hidden || el.getClientRects().length === 0))
/**
 * 把主题 token 解析成浏览器实际用的颜色字符串（不写死颜色值），供点、圆环和图例的断言比较。
 * SVG 的 fill/stroke 与 HTML 的 background/border 各自用同一种探针，避免拿两种属性的序列化直接比较。
 */
const resolvePalette = (...names) => page.evaluate((tokens) => {
  const svgProbe = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
  svgProbe.style.display = 'none'
  const htmlProbe = document.createElement('span')
  htmlProbe.style.cssText = 'display:none;border:2px solid transparent'
  document.body.append(svgProbe, htmlProbe)
  const out = {}
  for (const name of tokens) {
    svgProbe.style.fill = `var(${name})`
    svgProbe.style.stroke = `var(${name})`
    htmlProbe.style.backgroundColor = `var(${name})`
    htmlProbe.style.borderColor = `var(${name})`
    const s = getComputedStyle(svgProbe)
    const h = getComputedStyle(htmlProbe)
    out[name] = { fill: s.fill, stroke: s.stroke, background: h.backgroundColor, border: h.borderTopColor }
  }
  svgProbe.remove()
  htmlProbe.remove()
  return out
}, names)
const active = () => page.locator('[data-slot="sidebar-menu-sub-button"][data-active="true"]').getAttribute('href')
/** 正文在 ScrollArea 的视口里滚动：把视口滚到最底。 */
const scrollMainToBottom = () => page.evaluate(() => {
  const viewport = document.querySelector('[data-main-scroll] [data-slot="scroll-area-viewport"]')
  viewport.scrollTop = viewport.scrollHeight
})
const handle = page.getByRole('separator', { name: '调整正文宽度（右侧）' })
const handleLeft = page.getByRole('separator', { name: '调整正文宽度（左侧）' })
const column = page.locator('.resizable-content-column')
const jump = async id => {
  await page.locator(`#${id}`).evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await page.waitForFunction(expected => document.querySelector('[data-slot="sidebar-menu-sub-button"][data-active="true"]')?.getAttribute('href') === `#${expected}`, id)
}
const point = async (kind, index = 0) => {
  const canvas = demo.locator('canvas')
  await canvas.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  return canvas.evaluate((el, [type, i]) => {
    const network = el.__net
    const item = type === 'unit' ? network.units[0][i]
      : type === 'knob' ? network.edgeIndex[0][i].knob
      : type === 'bias' ? (network.units[0][i].biasEdge?.knob ?? network.units[0][i].biasKnob)
      : network.inputs[i]
    const r = el.getBoundingClientRect()
    const scale = r.width / 480
    return { x: r.left + item.x * scale, y: r.top + item.y * scale, scale }
  }, [kind, index])
}
/** 把旋钮拖到最右（+2）或最左（−2）：指针在旋钮右下/左下 45° 时角度被钳制到边界。 */
const turnKnob = async (kind, index, direction) => {
  const p = await point(kind, index)
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
  await page.mouse.move(p.x + 40 * direction, p.y + 40, { steps: 4 })
  await page.mouse.up()
}
const clickSwitch = async index => {
  const p = await point('input', index)
  await page.mouse.click(p.x, p.y)
}
/** 把两个输入开关拨到目标值：只在与目标不同时点击，避免把已为 1 的输入拨回去。 */
const ensureInputs = async wanted => {
  for (const i of [0, 1]) {
    const current = Math.round(await net((el, index) => el.__net.inputs[index].value, i))
    if (current !== wanted[i]) {
      await clickSwitch(i)
      await settled()
    }
  }
}
const setContentWidth = async width => {
  await handle.focus()
  // 手柄只有 40px 步进和三个边界键：560 / 900 / 1400 直接用 Home / Enter / End。
  if (width === 900) return page.keyboard.press('Enter')
  if (width === 560) return page.keyboard.press('Home')
  if (width === 1400) return page.keyboard.press('End')
  await page.keyboard.press('Home')
  for (let value = 560; value < width; value += 40) await page.keyboard.press('ArrowRight')
}
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
/** 小框卡片组的几何快照：Card 槽位、最大化按钮与各槽位的位置。 */
const cardSnapshot = (stepId) => page.evaluate((id) => {
  const step = document.getElementById(id)
  // 正文在 ScrollArea 的视口里滚动；点最大化按钮时 Playwright 会把它滚进视口，
  // 页面变高后滚动条位置也随之变化。纵向位置统一加上 scrollTop 换算成内容坐标，
  // 这样「最大化前记录的坐标」和「还原后的坐标」才能直接比较。
  const scrollTop = document.querySelector('[data-main-scroll] [data-slot="scroll-area-viewport"]')?.scrollTop ?? 0
  const box = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }
  }
  return {
    scrollTop: +scrollTop.toFixed(1),
    grid: box(step.querySelector('[data-demo-cards]')),
    cards: [...step.querySelectorAll('[data-demo-card]')].map((el) => {
      const card = el.querySelector('[data-slot="card"]')
      const button = el.querySelector('[data-card-maximize]')
      const q = (sel) => box(el.querySelector(sel))
      const rect = box(el)
      return {
        key: el.getAttribute('data-demo-card'),
        maximized: el.getAttribute('data-maximized') === 'true',
        rect,
        /** 纵向内容坐标（视口坐标 + 正文滚动量）：不受点按钮时自动滚动的影响。 */
        docT: +(rect.t + scrollTop).toFixed(1),
        header: q('[data-slot="card-header"]'),
        title: q('[data-slot="card-title"]'),
        description: q('[data-slot="card-description"]'),
        action: q('[data-slot="card-action"]'),
        content: q('[data-slot="card-content"]'),
        footer: q('[data-slot="card-footer"]'),
        sectionClass: el.getAttribute('class') ?? '',
        cardClass: card?.getAttribute('class') ?? '',
        cardSize: card?.getAttribute('data-size') ?? null,
        slots: {
          card: !!card,
          header: !!el.querySelector('[data-slot="card-header"]'),
          title: !!el.querySelector('[data-slot="card-title"]'),
          description: !!el.querySelector('[data-slot="card-description"]'),
          action: !!el.querySelector('[data-slot="card-action"]'),
          content: !!el.querySelector('[data-slot="card-content"]'),
          footer: !!el.querySelector('[data-slot="card-footer"]'),
        },
        button: button ? {
          hook: button.getAttribute('data-card-maximize'),
          label: button.getAttribute('aria-label'),
          pressed: button.getAttribute('aria-pressed'),
          variant: button.getAttribute('data-variant'),
          slot: button.getAttribute('data-slot'),
          title: button.getAttribute('title'),
          inAction: !!button.closest('[data-slot="card-action"]'),
          icons: button.querySelectorAll('svg').length,
        } : null,
      }
    }),
  }
}, stepId)
/** 等某张卡片最大化落稳：占满整行、方形、排在 DOM 第一位。 */
const waitMaximized = (stepId, key) => page.waitForFunction(([id, k]) => {
  const step = document.getElementById(id)
  const cards = [...step.querySelectorAll('[data-demo-card]')]
  const card = cards.find((el) => el.getAttribute('data-demo-card') === k)
  if (!card || card.getAttribute('data-maximized') !== 'true' || cards[0] !== card) return false
  const grid = step.querySelector('[data-demo-cards]')?.getBoundingClientRect()
  const r = card.getBoundingClientRect()
  return !!grid && Math.abs(r.width - grid.width) < 1.5 && Math.abs(r.height - r.width) < 1.5
}, [stepId, key])
/** 等所有卡片还原：没有最大化项，DOM 顺序回到原来的方格位置。 */
const waitRestored = (stepId, keys) => page.waitForFunction(([id, ks]) => {
  const step = document.getElementById(id)
  const cards = [...step.querySelectorAll('[data-demo-card]')]
  if (cards.some((el) => el.getAttribute('data-maximized') === 'true')) return false
  return cards.map((el) => el.getAttribute('data-demo-card')).join() === ks.join()
}, [stepId, keys])
/** 七个演示步骤的小框卡片顺序（cardKey），以及哪些卡片有 CardFooter（图例/公式/说明）。 */
const CARD_DEMOS = {
  'step-neuron-andor': ['activation', 'input-space', 'truth-table'],
  'step-perceptron-rule': ['activation', 'input-space', 'truth-table'],
  'step-perceptron-book': ['activation', 'input-space', 'truth-table'],
  'step-hidden-repr': ['activation', 'input-space', 'hidden-space', 'truth-table'],
  'step-descent-lms': ['neuron', 'loss', 'params', 'input-space', 'truth-table'],
  'step-backprop-bp': ['activation', 'delta', 'loss', 'output-space-1', 'output-space-2', 'truth-table'],
  'step-mnist-replay': ['curve-loss', 'curve-acc', 'readout'],
}
const CARD_FOOTERS = {
  'step-neuron-andor': ['activation', 'input-space'],
  'step-perceptron-rule': ['activation', 'input-space'],
  'step-perceptron-book': ['activation', 'input-space'],
  'step-hidden-repr': ['activation', 'input-space', 'hidden-space'],
  'step-descent-lms': ['input-space'],
  'step-backprop-bp': ['activation', 'output-space-1', 'output-space-2'],
  'step-mnist-replay': [],
}
/** 主画布（旋钮网络）所在的演示：主画布不属于任何小框卡片。 */
const MAIN_CANVAS_STEPS = ['step-neuron-andor', 'step-perceptron-rule', 'step-perceptron-book', 'step-hidden-repr', 'step-backprop-bp']

try {
  await page.goto(url)
  await page.waitForFunction((n) => document.querySelectorAll('[data-step]').length === n, BLOCKS)
  check('default-dark', await page.evaluate(() => document.documentElement.classList.contains('dark') && document.title === '从神经元到大模型'))
  check('stable-step-anchors', await page.evaluate((ids) => ids.every((id) => document.getElementById(id)?.matches('article[tabindex="-1"]')), STEPS), STEPS)
  // 画布数量按设计核对：每个演示至多一个神经元画布；梯度下降一节的输入空间卡片还带一张三维视图画布。
  const canvases = await page.evaluate((ids) => ids.map((id) => document.getElementById(id)?.querySelectorAll('canvas').length ?? -1), STEPS)
  const expectedCanvases = id => {
    if (id === 'step-mnist-replay') return [MNIST_CANVASES]
    const knobs = CANVAS_STEPS.includes(id) ? 1 : 0
    return (SURFACE_STEPS.includes(id) ? [0, 1] : [0]).map((surface) => knobs + surface)
  }
  check('canvases-match-design', STEPS.every((id, i) => expectedCanvases(id).includes(canvases[i])), canvases)
  // 引子在第一节之前，不占时间轴节点：先说图，再说要做什么，最后引出第一节。
  const intro = await page.evaluate(() => {
    const el = document.querySelector('#intro-goal')
    const first = document.querySelector('[data-step]')
    const figure = el?.querySelector('figure, svg')
    const paragraphs = [...el.querySelectorAll('.typeset.typeset-docs > p')].map(p => p.textContent.trim())
    return {
      present: !!el,
      title: el?.querySelector('h1')?.textContent,
      beforeFirstStep: !!el && !!first && el.getBoundingClientRect().top < first.getBoundingClientRect().top,
      text: el?.textContent ?? '',
      steps: document.querySelectorAll('[data-step]').length,
      paragraphs,
      // 图片夹在两段文字之间。
      figureBetween: !!figure && paragraphs.length === 2
        && figure.getBoundingClientRect().top > el.querySelector('.typeset.typeset-docs > p').getBoundingClientRect().bottom
        && figure.getBoundingClientRect().bottom < el.querySelectorAll('.typeset.typeset-docs > p')[1].getBoundingClientRect().top,
    }
  })
  check('course-intro-first', intro.present && intro.title === '识别手写数字' && intro.beforeFirstStep, intro)
  check('intro-leads-with-images', intro.figureBetween
    && intro.paragraphs[0].includes('四张图') && intro.paragraphs[0].includes('机器怎样学会认出手写数字'), intro)
  check('intro-ends-with-neuron', intro.paragraphs[1] === '接下来从一个神经元开始。', intro.paragraphs)
  // 引子不提前介绍数据集细节，也不出现“课”字。
  check('intro-no-dataset-detail', !intro.text.includes('MNIST') && !intro.text.includes('课') && !intro.text.includes('训练图'), intro.text)
  // 7 节 13 步 + 无步骤的小结。第 2 节两步（1958 感知机与 Mark I → 1969 异或），第 3 节三步（联想神经元 → 网络 → 隐藏表示），第 6 节两步（历史 → 回放，源码直接跟在回放演示下方），第 7 节小结没有步骤。
  const chapterStructure = await page.evaluate(() => [...document.querySelectorAll('section[id^="chapter-"]')].map((el) => ({
    id: el.id,
    title: el.querySelector('h1')?.textContent ?? null,
    steps: [...el.querySelectorAll('[data-step]')].map((step) => ({
      id: step.id,
      title: step.querySelector('[data-testid="step-title"]')?.textContent ?? null,
      era: step.querySelector('[data-era]')?.textContent ?? null,
    })),
  })))
  check('chapter-step-structure', chapterStructure.map((c) => c.id).join() === 'chapter-neuron,chapter-perceptron,chapter-hidden,chapter-descent,chapter-backprop,chapter-mnist,chapter-summary'
    && chapterStructure.map((c) => c.title).join() === '一个神经元,感知机：从会算到会学,隐藏层,平方误差与梯度下降,反向传播,MNIST 上的 MLP,小结'
    && chapterStructure.map((c) => c.steps.length).join() === '2,2,3,2,2,2,0', chapterStructure)
  const summaryStructure = await page.evaluate(() => {
    const chapter = document.querySelector('#chapter-summary')
    return {
      chapter: !!chapter,
      steps: chapter?.querySelectorAll('[data-step]').length ?? -1,
      sectionScene: chapter?.getAttribute('data-scene') ?? null,
      sectionStep: chapter?.getAttribute('data-step') ?? null,
      tables: chapter?.querySelectorAll('table').length ?? 0,
      legacy: ['step-summary-parts', 'step-summary-open', 'step-summary-next'].filter((id) => document.getElementById(id)).length,
    }
  })
  check('summary-step-order', chapterStructure[6].steps.length === 0 && summaryStructure.chapter
    && summaryStructure.steps === 0 && summaryStructure.sectionScene === '6' && summaryStructure.sectionStep === '0'
    && summaryStructure.tables === 1 && summaryStructure.legacy === 0, { steps: chapterStructure[6].steps, ...summaryStructure })
  const summaryCopy = await page.evaluate(() => {
    const chapter = document.querySelector('#chapter-summary')
    const typeset = chapter?.querySelector('header .typeset.typeset-docs')
    const paragraphs = [...(typeset?.querySelectorAll(':scope > p') ?? [])].map((el) => el.textContent.replace(/\s+/g, ' ').trim())
    const headers = [...(chapter?.querySelectorAll('table thead th') ?? [])].map((el) => el.textContent.replace(/\s+/g, ' ').trim())
    const rows = [...(chapter?.querySelectorAll('table tbody tr') ?? [])].map((tr) => tr.textContent.replace(/\s+/g, ' ').trim())
    return {
      intro: paragraphs[0] ?? '',
      paragraphs,
      headers,
      rows,
      lastPara: paragraphs.at(-1) ?? '',
      tableAfterIntro: typeset?.children[0]?.tagName === 'P' && typeset?.children[1]?.tagName === 'TABLE',
      all: chapter?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    }
  })
  const expectedParts = [
    ['线性层', 'GPT 的前馈网络和输出头'],
    ['激活函数', 'GPT 中的 GELU'],
    ['损失函数', 'softmax + 交叉熵'],
    ['梯度下降', 'Adam'],
    ['反向传播', '自动求导'],
  ]
  check('summary-copy', summaryCopy.intro.startsWith('开头问：机器怎样学会认出手写数字？走到这里，答案可以拆成五个零件。')
    && summaryCopy.tableAfterIntro && summaryCopy.paragraphs.length === 3
    && summaryCopy.paragraphs[1].startsWith('这五样零件是整个系列的基础。')
    && summaryCopy.headers.join() === '构件,作用,GPT 中的对应'
    && summaryCopy.rows.length === expectedParts.length
    && expectedParts.every(([name, gpt]) => summaryCopy.rows.some((r) => r.includes(name) && r.includes(gpt)))
    && summaryCopy.lastPara.endsWith('今天的大模型跑的也是同一个循环。')
    && ['留下的问题', '三个问题还没有解决', '四个问题', '梯度靠手推', '损失会饱和', '训练不稳定', '输入定长', '下一课', '第三课', '下一步']
      .every((text) => !summaryCopy.all.includes(text)),
    { intro: summaryCopy.intro, headers: summaryCopy.headers, lastPara: summaryCopy.lastPara, rows: summaryCopy.rows, paragraphs: summaryCopy.paragraphs })
  // 全页可见文本与所有 aria-label/title/alt 里都不出现“课”字（技术标识 courseware/Lesson 等不在此列）。
  const lessonWording = await page.evaluate(() => {
    const hits = []
    const add = (where, value) => {
      if (value && value.includes('课')) hits.push(`${where}: ${value.replace(/\s+/g, ' ').slice(0, 120)}`)
    }
    add('document.title', document.title)
    add('body.innerText', document.body.innerText)
    for (const el of document.querySelectorAll('[aria-label], [title], [alt], [placeholder]')) {
      for (const attr of ['aria-label', 'title', 'alt', 'placeholder']) add(`${el.tagName}[${attr}]`, el.getAttribute(attr))
    }
    const clone = document.body.cloneNode(true)
    clone.querySelectorAll('script, style, noscript').forEach((node) => node.remove())
    add('body.textContent（排除 script/style）', clone.textContent ?? '')
    return { hits }
  })
  check('no-lesson-wording', lessonWording.hits.length === 0, lessonWording.hits.slice(0, 20))
  // 页面不含外链/外部资源：所有 a[href] 都是站内 # 锚点；无 http(s) 链接/target="_blank"；Mark I 图注只留纯文本署名。
  const externalLinks = await page.evaluate(() => {
    const anchors = [...document.querySelectorAll('a[href]')]
    const hrefs = anchors.map((a) => a.getAttribute('href') ?? '')
    const visibleText = document.body.innerText ?? ''
    const urls = visibleText.match(/https?:\/\/\S+/g) ?? []
    const mark1 = [...document.querySelectorAll('figcaption')].find((el) => el.textContent.includes('Wikimedia Commons'))
    return {
      anchorCount: anchors.length,
      nonHashHrefs: hrefs.filter((h) => !h.startsWith('#')),
      httpAttributes: document.querySelectorAll('[href^="http"], [src^="http"], link[href^="http"]').length,
      blankTargets: document.querySelectorAll('[target="_blank"]').length,
      urlText: urls.slice(0, 10),
      imgExternal: [...document.images].filter((img) => /^https?:/i.test(img.getAttribute('src') ?? '')).length,
      mark1: mark1 ? {
        text: mark1.textContent.replace(/\s+/g, ' ').trim(),
        links: mark1.querySelectorAll('a').length,
        images: mark1.querySelectorAll('img').length,
      } : null,
    }
  })
  check('no-external-links', externalLinks.anchorCount > 0 && externalLinks.nonHashHrefs.length === 0
    && externalLinks.httpAttributes === 0 && externalLinks.blankTargets === 0 && externalLinks.urlText.length === 0
    && externalLinks.imgExternal === 0
    && externalLinks.mark1 && externalLinks.mark1.links === 0
    && externalLinks.mark1.text.includes('来源：Wikimedia Commons。')
    && !externalLinks.mark1.text.includes('http'), externalLinks)
  check('perceptron-step-order', chapterStructure[1].steps.map((s) => `${s.id}:${s.era}:${s.title}`).join() === 'step-perceptron-rule:1958:感知机与 Mark I,step-perceptron-book:1969:异或', chapterStructure[1].steps)
  check('hidden-step-order', chapterStructure[2].steps.map((s) => `${s.id}:${s.title}`).join() === 'step-hidden-hidden-layer:联想神经元就是隐藏层,step-hidden-why:一个带隐藏层的网络,step-hidden-repr:隐藏表示', chapterStructure[2].steps)
  check('mnist-step-order', chapterStructure[5].steps.map((s) => `${s.id}:${s.era ?? ''}:${s.title}`).join() === 'step-mnist-history:1989:从手写邮编到今天的大模型,step-mnist-replay::回放一次训练', chapterStructure[5].steps)
  // Mark I 随步骤移到第 2 节步骤 1：第 1、3 节不再有 Mark I 原理图，旧锚点 #step-hidden-mark1 也不存在。
  check('mark1-in-perceptron', await page.locator('#step-hidden-mark1').count() === 0
    && await page.locator('#chapter-neuron svg[aria-label="Mark I 感知机原理"]').count() === 0
    && await page.locator('#chapter-perceptron #step-perceptron-rule svg[aria-label="Mark I 感知机原理"]').count() === 1
    && await page.locator('#chapter-hidden svg[aria-label="Mark I 感知机原理"]').count() === 0,
    await page.evaluate(() => ({
      oldAnchor: document.querySelectorAll('#step-hidden-mark1').length,
      neuron: document.querySelectorAll('#chapter-neuron svg[aria-label="Mark I 感知机原理"]').length,
      perceptron: document.querySelectorAll('#chapter-perceptron #step-perceptron-rule svg[aria-label="Mark I 感知机原理"]').length,
      hidden: document.querySelectorAll('#chapter-hidden svg[aria-label="Mark I 感知机原理"]').length,
    })))
  check('initial-position', await active() === '#step-neuron-mcculloch', await active())
  // ---------- 官方 Sidebar（sidebar-08 结构）：展开态 16rem、章节/步骤导航、页脚、页面顶栏 ----------
  /** 一次量出目录的几何与语义状态；展开/收起都用同一份快照。 */
  const sidebarSnapshot = () => page.evaluate(() => {
    const gapEl = document.querySelector('[data-slot="sidebar-gap"]')
    const container = document.querySelector('[data-slot="sidebar-container"]')
    const content = document.querySelector('[data-slot="sidebar-content"]')
    const header = document.querySelector('[data-slot="sidebar-header"]')
    const footer = document.querySelector('[data-slot="sidebar-footer"]')
    const main = content.querySelector('[data-nav="main"]')
    const inset = document.querySelector('[data-slot="sidebar-inset"]')
    const panel = container.getBoundingClientRect()
    const brand = header.querySelector('[data-slot="sidebar-menu-button"]')
    const rows = [...content.querySelectorAll('[data-scene-chip]')]
    const actions = [...content.querySelectorAll('[data-scene-action]')]
    const buttons = [...content.querySelectorAll('[data-slot="sidebar-menu-button"]')]
    const subs = [...content.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')]
    const panels = [...content.querySelectorAll('[data-slot="collapsible-content"]')]
    const badges = [...content.querySelectorAll('[data-slot="sidebar-menu-badge"]')]
    const themeBlock = footer.querySelector('[data-theme-toggle]')
    return {
      gap: Math.round(gapEl.getBoundingClientRect().width),
      panelWidth: Math.round(panel.width),
      insetTag: inset.tagName,
      insetLeft: Math.round(inset.getBoundingClientRect().left),
      headerHeight: Math.round(header.getBoundingClientRect().height),
      mainChapterLinks: main.querySelectorAll('a[href^="#chapter-"]').length,
      mainStepLinks: main.querySelectorAll('a[href^="#step-"]').length,
      buttonWidths: buttons.map((b) => Math.round(b.getBoundingClientRect().width)),
      buttonHeights: buttons.map((b) => Math.round(b.getBoundingClientRect().height)),
      subHeights: subs.map((b) => Math.round(b.getBoundingClientRect().height)),
      visibleSubs: subs.filter((s) => s.getClientRects().length > 0).length,
      labelDisplay: buttons.map((b) => getComputedStyle(b.lastElementChild).display),
      labelWrap: buttons.map((b) => getComputedStyle(b.lastElementChild).whiteSpace),
      // 每章行首是数字方块（aria-hidden）：展开/收起态都显示章节序号 1–7（20×20），
      // 收起态行内可见文字只剩数字，当前章数字方块右下角是 sidebar-primary 高亮小圆点。
      numberTexts: rows.map((r) => r.querySelector('[data-scene-number]')?.textContent.trim() ?? ''),
      numberVisible: rows.map((r) => {
        const el = r.querySelector('[data-scene-number]')
        return !!el && el.getClientRects().length > 0
      }),
      numberBoxes: rows.map((r) => {
        const box = r.querySelector('[data-scene-number]')?.getBoundingClientRect()
        return box ? `${Math.round(box.width)}x${Math.round(box.height)}` : ''
      }),
      rowSvgs: rows.map((r) => r.querySelectorAll('svg').length),
      rowTexts: rows.map((r) => r.innerText.trim()),
      dots: rows.map((r) => (r.querySelector('[data-scene-number]')?.className ?? '').toString().includes('bg-sidebar-primary')),
      // 展开态当前章的步骤进度（官方 SidebarMenuBadge），icon 收起态由官方类名隐藏。
      badges: badges.map((b) => ({ text: b.textContent.trim(), visible: b.getClientRects().length > 0 })),
      // 信息改用官方 Tooltip（收起态悬停显示），元素上不再写原生 title。
      nativeTitles: rows.map((r) => r.getAttribute('title') ?? ''),
      tooltipTriggers: rows.map((r) => r.hasAttribute('data-base-ui-tooltip-trigger')),
      activeChips: [...content.querySelectorAll('[data-scene-chip][data-active="true"]')].map((b) => b.getAttribute('data-scene-chip')),
      // 章节行只做导航，不再自己带 aria-expanded；展开状态只由行尾 action（官方 CollapsibleTrigger）承担。
      rowAriaExpanded: rows.map((r) => r.hasAttribute('aria-expanded')),
      actionExpanded: actions.map((r) => r.getAttribute('aria-expanded')),
      actionNames: actions.map((r) => r.getAttribute('aria-label')),
      panelHidden: panels.map((p) => p.hasAttribute('hidden')),
      brand: brand ? {
        tag: brand.tagName,
        size: brand.getAttribute('data-size'),
        href: brand.getAttribute('href'),
        nativeTitle: brand.getAttribute('title'),
        tooltipTrigger: brand.hasAttribute('data-base-ui-tooltip-trigger'),
        lines: brand.querySelectorAll('.grid > span').length,
        iconTile: !!brand.querySelector('.bg-sidebar-primary'),
      } : null,
      headerText: header.innerText,
      // 页脚主题行是官方 SidebarMenuButton：展开态「图标 + 主题 + 当前配色」，收起态只剩图标。
      theme: themeBlock ? {
        size: themeBlock.getAttribute('data-size'),
        label: themeBlock.getAttribute('aria-label'),
        nativeTitle: themeBlock.getAttribute('title'),
        tooltipTrigger: themeBlock.hasAttribute('data-base-ui-tooltip-trigger'),
        text: themeBlock.innerText.replace(/\s+/g, ' ').trim(),
        icons: themeBlock.querySelectorAll('svg').length,
      } : null,
      footerText: footer.innerText,
      navOverflowX: content.scrollWidth > content.clientWidth + 1,
      text: container.innerText,
    }
  })
  /** 页脚只剩主题切换一行（官方菜单行），撑满 p-2 内边距内的整行、贴在侧栏底部。 */
  const footerMetrics = () => page.evaluate(() => {
    const panel = document.querySelector('[data-slot="sidebar-container"]')
    const footer = panel.querySelector('[data-slot="sidebar-footer"]')
    const p = panel.getBoundingClientRect()
    const f = footer.getBoundingClientRect()
    const buttons = [...footer.querySelectorAll('button')]
    const boxes = buttons.map((b) => b.getBoundingClientRect())
    const themeRow = footer.querySelector('[data-theme-toggle]')
    const round = (value) => +value.toFixed(1)
    const borderTop = parseFloat(getComputedStyle(footer).borderTopWidth)
    const icon = (b) => {
      const r = b.querySelector('svg').getBoundingClientRect()
      return {
        left: round(r.left - p.left),
        right: round(p.left + panel.clientWidth - r.right),
        top: round(r.top - f.top - borderTop),
        bottom: round(p.bottom - r.bottom),
      }
    }
    return {
      count: buttons.length,
      // 唯一一行主题按钮相对面板的四个内边距（页脚 p-2 上下左右都是 8px）。
      left: round(boxes[0].left - p.left),
      top: round(boxes[0].top - f.top - borderTop),
      right: round(p.left + panel.clientWidth - boxes[0].right),
      bottom: round(p.bottom - boxes[0].bottom),
      rowAtBottom: Math.abs(f.bottom - p.bottom) <= 1,
      heights: boxes.map((b) => Math.round(b.height)),
      widths: boxes.map((b) => Math.round(b.width)),
      fullWidth: boxes.every((b) => Math.abs(b.width - (panel.clientWidth - 16)) <= 1),
      inside: boxes.every((b) => b.top >= p.top - 0.5 && b.bottom <= p.bottom + 0.5 && b.left >= p.left - 0.5 && b.right <= p.right + 0.5),
      iconInsets: buttons.map(icon),
      labels: buttons.map((b) => b.getAttribute('aria-label')),
      theme: themeRow ? {
        size: themeRow.getAttribute('data-size'),
        label: themeRow.getAttribute('aria-label'),
        nativeTitle: themeRow.getAttribute('title'),
        tooltipTrigger: themeRow.hasAttribute('data-base-ui-tooltip-trigger'),
        text: themeRow.innerText.replace(/\s+/g, ' ').trim(),
        icons: themeRow.querySelectorAll('svg').length,
      } : null,
      overflowX: footer.scrollWidth > footer.clientWidth + 1,
    }
  })
  /** 页脚只剩一行主题按钮：贴齐 p-2（左/右/上/下都是 8px），撑满整行，且不横向溢出。 */
  const evenFooter = (m) => m.count === 1
    && ['left', 'right', 'top', 'bottom'].every((key) => Math.abs(m[key] - 8) <= 1)
    && m.fullWidth && m.inside && !m.overflowX
  /** 官方 page.tsx 的顶栏：触发器 + 竖分隔线 + 面包屑（桌面「章节 / 步骤」）+ 右侧阅读位置。 */
  const headerState = () => page.evaluate(() => {
    const header = document.querySelector('[data-page-header]')
    const chapterEl = document.querySelector('[data-breadcrumb-chapter]')
    const stepEl = document.querySelector('[data-breadcrumb-step]')
    const trigger = header?.querySelector('[data-slot="sidebar-trigger"]')
    return {
      height: Math.round(header?.getBoundingClientRect().height ?? 0),
      chapter: chapterEl?.textContent.trim() ?? null,
      chapterHref: chapterEl?.getAttribute('href') ?? null,
      chapterVisible: !!chapterEl && chapterEl.getClientRects().length > 0,
      step: stepEl?.textContent.trim() ?? null,
      current: stepEl?.getAttribute('aria-current'),
      triggerLabel: trigger?.getAttribute('aria-label'),
      triggerVisible: !!trigger && trigger.getClientRects().length > 0,
      progress: document.querySelector('[data-reading-progress]')?.textContent.replace(/\s+/g, ' ').trim(),
    }
  })
  const expandedSidebar = await sidebarSnapshot()
  check('sidebar-expanded-width', expandedSidebar.gap === SIDEBAR_EXPANDED && expandedSidebar.panelWidth === SIDEBAR_EXPANDED, expandedSidebar)
  check('sidebar-inset-structure', expandedSidebar.insetTag === 'MAIN' && expandedSidebar.insetLeft === SIDEBAR_EXPANDED, expandedSidebar)
// 官方 SidebarHeader：品牌条是 size=lg 的菜单按钮（图标方块 + 两行文字），链接回导言。
  check('sidebar-header-brand', expandedSidebar.brand?.tag === 'A' && expandedSidebar.brand?.size === 'lg'
    && expandedSidebar.brand?.href === '#intro-goal' && expandedSidebar.brand?.lines === 2 && expandedSidebar.brand?.iconTile
    && expandedSidebar.brand?.nativeTitle === null && expandedSidebar.brand?.tooltipTrigger
    && expandedSidebar.headerText.includes('从神经元到大模型') && expandedSidebar.headerText.includes('神经网络怎么学会认数字'), expandedSidebar.brand)
  check('sidebar-lists-chapters', expandedSidebar.mainChapterLinks === CHAPTERS && expandedSidebar.mainStepLinks === TOTAL, expandedSidebar)
  // 每章行首是数字方块：1–7 与章节顺序一致、方块可见且为 20×20，行内不再有 lucide 图标；旁边仍是章节标题。
  check('expanded-chapter-icons', expandedSidebar.numberTexts.join() === CHAPTER_NUMBERS.join()
    && expandedSidebar.numberVisible.every(Boolean) && expandedSidebar.numberBoxes.every((box) => box === '20x20')
    && expandedSidebar.rowSvgs.every((count) => count === 0)
    && expandedSidebar.rowTexts[0].includes('一个神经元') && expandedSidebar.rowTexts.every(Boolean), {
    numbers: expandedSidebar.numberTexts,
    boxes: expandedSidebar.numberBoxes,
    rows: expandedSidebar.rowTexts,
  })
  check('sidebar-menu-rows-fit', expandedSidebar.buttonHeights.every((h) => h <= 33)
    && expandedSidebar.subHeights.every((h) => h <= 29) && expandedSidebar.labelWrap.every((whiteSpace) => whiteSpace === 'nowrap'), expandedSidebar)
  check('expanded-no-horizontal-scrollbars', !expandedSidebar.navOverflowX, expandedSidebar)
  check('expanded-active-step', await active() === '#step-neuron-mcculloch' && await page.locator('[data-slot="sidebar-menu-sub-button"][data-active="true"]').getAttribute('aria-current') === 'step', await active())
  // 当前章高亮 + 图标右下角的小圆点（收起成图标栏后只靠它和 tooltip 表示进度）。
  check('expanded-active-chapter', expandedSidebar.activeChips.join() === '0'
    && expandedSidebar.dots[0] && expandedSidebar.dots.filter(Boolean).length === 1, {
    chips: expandedSidebar.activeChips,
    dots: expandedSidebar.dots,
  })
  // 官方 nav-main：有步骤的 6 章各是一个 Collapsible，当前章节默认展开、其余收起；小结没有步骤，也没有箭头/子列表。
  // 行尾箭头是唯一的 CollapsibleTrigger，章节行只负责导航、不再暴露 aria-expanded。
  check('sidebar-collapsible-structure', expandedSidebar.actionExpanded.join() === 'true,false,false,false,false,false'
    && expandedSidebar.actionNames.length === CHAPTERS - 1 && expandedSidebar.panelHidden.length === CHAPTERS - 1
    && expandedSidebar.rowAriaExpanded.every((carried) => !carried)
    && expandedSidebar.panelHidden.filter(Boolean).length === CHAPTERS - 2 && expandedSidebar.visibleSubs === 2
    && expandedSidebar.actionNames.every((name) => /第 \d 节 .+的步骤/.test(name ?? ''))
    && await page.locator('[data-scene-action="6"]').count() === 0
    // 无步骤章节的行也是 Collapsible 的 li（data-slot="collapsible"），按 li 查子步骤链接为空。
    && await page.locator('[data-scene-chip="6"]').evaluate((el) => el.closest('li')?.querySelectorAll('[data-slot="sidebar-menu-sub-button"]').length === 0), expandedSidebar)
  // 展开态当前章的行尾是步骤进度（官方 SidebarMenuBadge）：第 1 节第 1 / 2 步。
  check('expanded-step-badge', expandedSidebar.badges.length === 1
    && expandedSidebar.badges[0].visible && expandedSidebar.badges[0].text === '1/2', expandedSidebar.badges)
  const expandedFooter = await footerMetrics()
  // 页脚只剩主题切换一行：整行宽（fullWidth）、32px 高，撑满页脚 p-2；折叠/展开改由正文顶栏的触发器负责。
  check('sidebar-footer-expanded', evenFooter(expandedFooter) && expandedFooter.heights.join() === '32'
    && expandedFooter.labels[0] === '切换到浅色主题', expandedFooter)
  // 主题行是官方 SidebarMenuButton：展开态图标 + 「主题」+ 当前配色（深色），tooltip/aria-label 沿用原文案。
  check('sidebar-theme-menu-row', expandedFooter.theme?.size === 'default'
    && expandedFooter.theme?.label === '切换到浅色主题' && expandedFooter.theme?.nativeTitle === null && expandedFooter.theme?.tooltipTrigger
    && expandedFooter.theme.icons === 1 && expandedFooter.theme.text.includes('主题') && expandedFooter.theme.text.includes('深色'), expandedFooter.theme)
  const expandedHeader = await headerState()
  check('page-header-breadcrumb', expandedHeader.height === 64
    && expandedHeader.chapter === '一个神经元' && expandedHeader.chapterHref === '#chapter-neuron'
    && expandedHeader.chapterVisible && expandedHeader.step === '第一个神经元模型'
    && expandedHeader.current === 'page' && expandedHeader.triggerVisible
    && expandedHeader.triggerLabel === '收起导航', expandedHeader)
  check('page-header-progress', expandedHeader.progress === '第 1 / 7 节 · 步骤 1 / 2', expandedHeader.progress)
  await page.screenshot({ path: path.join(out, '01-top.png') })

  // sidebar-08 的折叠：行尾箭头是官方 CollapsibleTrigger，只控制步骤列表，不改变阅读位置。
  // 章节允许多开：打开第 2 章时第 1 章保持展开，两章的步骤链接同时可见（各 2 条）。
  await page.locator('[data-scene-action="1"]').click()
  await page.waitForFunction(() => document.querySelector('[data-scene-action="1"]')?.getAttribute('aria-expanded') === 'true'
    && [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length === 4)
  const actionOpened = await page.evaluate(() => ({
    open: document.querySelector('[data-scene-action="1"]')?.getAttribute('aria-expanded'),
    first: document.querySelector('[data-scene-action="0"]')?.getAttribute('aria-expanded'),
    visible: [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length,
  }))
  check('chapter-action-expands', actionOpened.open === 'true' && actionOpened.first === 'true' && actionOpened.visible === 4, actionOpened)
  check('chapter-action-keeps-position', await active() === '#step-neuron-mcculloch', await active())
  await page.locator('[data-scene-action="1"]').click()
  await page.waitForFunction(() => document.querySelector('[data-scene-action="1"]')?.getAttribute('aria-expanded') === 'false'
    && [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length === 2)
  // 行尾箭头只收起自己那一章，第 1 章保持展开（多开）。
  check('chapter-action-collapses', await page.locator('[data-scene-action="1"]').getAttribute('aria-expanded') === 'false'
    && await page.locator('[data-scene-action="0"]').getAttribute('aria-expanded') === 'true')

  // 章节行只负责导航、选中态跟随阅读位置：读到哪一章就自动展开那一章（不关闭已展开的章）。
  await jump('step-perceptron-book')
  await page.waitForFunction(() => document.querySelector('[data-scene-action="1"]')?.getAttribute('aria-expanded') === 'true')
  await page.waitForTimeout(260)
  const arrowRotations = await page.evaluate(() => [...document.querySelectorAll('[data-scene-action]')].map((a) => getComputedStyle(a).rotate))
  // 多开语义下第 1、2 章都展开，两个箭头都转了 90°（CSS rotate 属性），其余仍是 none。
  check('chapter-arrow-rotates', arrowRotations[0] !== 'none' && arrowRotations[1] !== 'none'
    && arrowRotations.filter((r) => r !== 'none').length === 2, arrowRotations)
  const chapterSelected = await page.evaluate(() => ({
    active: document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip'),
    open: document.querySelector('[data-scene-action="1"]')?.getAttribute('aria-expanded'),
    visible: [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length,
  }))
  check('chapter-row-selects', chapterSelected.active === '1' && chapterSelected.open === 'true' && chapterSelected.visible === 4, chapterSelected)
  // 再点当前章节行：只跳到本节标题，不改变展开状态，可见步骤数仍是 4（第 1、2 章多开）。
  await page.locator('[data-scene-chip="1"]').click()
  await page.waitForFunction(() => location.hash === '#chapter-perceptron'
    && document.querySelector('[data-scene-action="1"]')?.getAttribute('aria-expanded') === 'true'
    && [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length === 4)
  check('chapter-row-keeps-expansion', await page.locator('[data-scene-action="1"]').getAttribute('aria-expanded') === 'true'
    && await page.evaluate(() => [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length === 4))
  // 等章节行触发的平滑滚动停稳，再回到开头的阅读位置。
  await page.waitForTimeout(600)
  // 回到开头的阅读位置，后续收起/展开的断言都从这里开始。
  await jump('step-neuron-mcculloch')
  await page.waitForFunction(() => document.querySelector('[data-scene-action="0"]')?.getAttribute('aria-expanded') === 'true')

  // ---------- 收起态：3rem icon 模式，只显示每章的数字方块，步骤列表保挂载但隐藏 ----------
  await setSidebar(false)
  const collapsedSidebar = await sidebarSnapshot()
  check('sidebar-collapsed-width', collapsedSidebar.gap === SIDEBAR_COLLAPSED && collapsedSidebar.panelWidth === SIDEBAR_COLLAPSED, collapsedSidebar)
  // 命中区 32×32，比 24px 的点击下限大，和官方 icon 模式一致（章节行、页脚块都收成图标）。
  check('timeline-hit-area', collapsedSidebar.buttonWidths.length > 0
    && collapsedSidebar.buttonWidths.every((w) => w === 32) && collapsedSidebar.buttonHeights.every((h) => h === 32), collapsedSidebar)
  // 收起态每章只剩图标：标题文字 display:none、子菜单全部隐藏；
  // 信息改由官方 Tooltip 提供（收起态悬停显示），行上不再写原生 title，但都挂着官方 trigger。
  check('collapsed-icon-buttons', collapsedSidebar.labelDisplay.every((display) => display === 'none')
    && collapsedSidebar.visibleSubs === 0 && collapsedSidebar.nativeTitles.every((title) => title === '')
    && collapsedSidebar.tooltipTriggers.every(Boolean)
    && collapsedSidebar.badges.length === 1 && !collapsedSidebar.badges[0].visible, collapsedSidebar)
  // 收起态每章只剩数字方块（20×20、可见）：图标内容就是章节序号 1–7，不再是 lucide 图标。
  check('collapsed-chapter-icons', collapsedSidebar.numberTexts.join() === CHAPTER_NUMBERS.join()
    && collapsedSidebar.numberVisible.every(Boolean)
    && collapsedSidebar.numberBoxes.every((box) => box === '20x20')
    && collapsedSidebar.rowSvgs.every((count) => count === 0), {
    numbers: collapsedSidebar.numberTexts,
    boxes: collapsedSidebar.numberBoxes,
  })
  // 语义反转：收起态照样显示 1–7 的数字方块，但每章行里只有数字、章节标题文字不显示。
  check('collapsed-shows-chapter-numbers', collapsedSidebar.numberVisible.every(Boolean)
    && collapsedSidebar.rowTexts.length === CHAPTERS
    && collapsedSidebar.rowTexts.every((text, i) => text === CHAPTER_NUMBERS[i]), {
    rows: collapsedSidebar.rowTexts,
    numbers: collapsedSidebar.numberTexts,
  })
  check('collapsed-header-icon-only', collapsedSidebar.brand?.lines === 2 && !collapsedSidebar.headerText.includes('从神经元到大模型'), collapsedSidebar.headerText)
  check('collapsed-footer-icon-only', !collapsedSidebar.footerText.includes('主题') && !collapsedSidebar.footerText.includes('深色'), collapsedSidebar.footerText)
  check('collapsed-hides-text', !collapsedSidebar.text.includes('一个神经元')
    && !collapsedSidebar.text.includes('第一个神经元模型'), collapsedSidebar.text)
  check('collapsed-hides-position-text', !collapsedSidebar.text.includes('当前位置'), collapsedSidebar.text)
  // 当前章仍可辨认：行高亮（data-active）+ 图标右下角唯一的高亮小圆点。
  check('collapsed-active-chapter', collapsedSidebar.activeChips.join() === '0'
    && collapsedSidebar.dots[0] && collapsedSidebar.dots.filter(Boolean).length === 1, {
    chips: collapsedSidebar.activeChips,
    dots: collapsedSidebar.dots,
  })
  const collapsedFooter = await footerMetrics()
  // 收起态的主题行只剩图标（16px），文字藏起来；信息改由官方 Tooltip（「主题」）在悬停时显示。
  check('sidebar-footer-collapsed', evenFooter(collapsedFooter) && collapsedFooter.heights.every((h) => h === 32)
    && collapsedFooter.theme?.icons === 1 && collapsedFooter.theme?.nativeTitle === null && collapsedFooter.theme?.tooltipTrigger
    && !collapsedFooter.theme.text.includes('主题'), collapsedFooter)
  // 收起态 3rem 里主题按钮 32×32，图标到四条边都是 16px。
  const insets = collapsedFooter.iconInsets
  check('button-insets-equal', insets.length === 1
    && ['left', 'right', 'top', 'bottom'].every((key) => Math.abs(insets[0][key] - 16) <= 1), { insets })
  check('theme-row-at-bottom-collapsed', collapsedFooter.count === 1 && collapsedFooter.rowAtBottom && collapsedFooter.inside, collapsedFooter)
  check('control-insets-equal-collapsed', evenFooter(collapsedFooter), collapsedFooter)
  check('collapsed-theme-button', await page.getByRole('button', { name: '切换到浅色主题' }).isVisible())
  await page.screenshot({ path: path.join(out, '04-sidebar-collapsed.png') })
  // 收起态的章节按钮仍是原生链接：指向本节标题，章节名在 aria-label 里；元素上没有原生 title。
  const collapsedChip = await page.locator('[data-scene-chip]').first().evaluate((el) => ({
    tag: el.tagName,
    href: el.getAttribute('href'),
    label: el.getAttribute('aria-label'),
    title: el.getAttribute('title'),
  }))
  check('chapter-chip-clickable', collapsedChip.tag === 'A' && collapsedChip.href === '#chapter-neuron'
    && collapsedChip.label === '第 1 节 一个神经元' && collapsedChip.title === null, collapsedChip)
  // 官方 Tooltip：收起态悬停章节数字，浮层出现在右侧、垂直居中；当前章带「第 N 节 · 标题 · 步骤 M/K」，其它章只带标题。
  await page.locator('[data-scene-chip="0"]').hover()
  await waitTooltip('第 1 节 · 一个神经元 · 步骤 1/2')
  const currentTip = await tooltipBox('[data-scene-chip="0"]', '第 1 节 · 一个神经元 · 步骤 1/2')
  await page.locator('[data-scene-chip="1"]').hover()
  await waitTooltip('第 2 节 · 感知机：从会算到会学')
  const otherTip = await tooltipBox('[data-scene-chip="1"]', '第 2 节 · 感知机：从会算到会学')
  // 无步骤的小结：Tooltip 只有「第 7 节 · 小结」，不带步骤进度。
  await page.locator('[data-scene-chip="6"]').hover()
  await waitTooltip('第 7 节 · 小结')
  const summaryTip = await tooltipBox('[data-scene-chip="6"]', '第 7 节 · 小结')
  check('chapter-chip-tooltip', currentTip?.text === '第 1 节 · 一个神经元 · 步骤 1/2'
    && otherTip?.text === '第 2 节 · 感知机：从会算到会学'
    && summaryTip?.text === '第 7 节 · 小结'
    && currentTip?.side === 'right' && otherTip?.side === 'right'
    && summaryTip?.side === 'right'
    && Math.abs(currentTip?.dy ?? 99) <= 2 && Math.abs(otherTip?.dy ?? 99) <= 2
    && Math.abs(summaryTip?.dy ?? 99) <= 2
    && currentTip?.trigger === 'A' && otherTip?.trigger === 'A' && summaryTip?.trigger === 'A',
    { current: currentTip, other: otherTip, summary: summaryTip })
  // 主题按钮与品牌条的 Tooltip：「主题」/「从神经元到大模型」，同样在收起态右侧显示。
  await page.locator('[data-theme-toggle]').hover()
  await waitTooltip('主题')
  const themeTip = await tooltipBox('[data-theme-toggle]', '主题')
  await page.locator('[data-brand]').hover()
  await waitTooltip('从神经元到大模型')
  const brandTip = await tooltipBox('[data-brand]', '从神经元到大模型')
  check('sidebar-tooltip-supports', themeTip?.text === '主题' && themeTip?.side === 'right' && themeTip?.trigger === 'BUTTON'
    && brandTip?.text === '从神经元到大模型' && brandTip?.side === 'right' && brandTip?.trigger === 'A', { theme: themeTip, brand: brandTip })
  // 官方 hidden 条件：悬停中切到展开态，浮层不能残留可见；切回收起态后离开触发元素即关闭。
  await page.locator('[data-scene-chip="1"]').hover()
  await waitTooltip('第 2 节 · 感知机：从会算到会学')
  await page.keyboard.press('Control+b')
  await settleSidebar(SIDEBAR_EXPANDED)
  await page.waitForTimeout(150)
  const hiddenWhenExpanded = await visibleTooltips()
  check('tooltip-hides-when-expanded', hiddenWhenExpanded.length === 0, hiddenWhenExpanded)
  await page.keyboard.press('Control+b')
  await settleSidebar(SIDEBAR_COLLAPSED)
  await page.mouse.move(700, 300)
  await waitNoVisibleTooltip()
  check('tooltip-closes-on-leave', (await visibleTooltips()).length === 0, await visibleTooltips())
  await page.locator('[data-scene-chip]').first().click()
  await page.waitForFunction(() => location.hash === '#chapter-neuron' && document.activeElement?.id === 'chapter-neuron')
  // 平滑滚动要等停稳再量标题位置。
  await page.waitForTimeout(800)
  // 页面顶栏 64px + 锚点 scroll-mt-8：标题落在正文视口顶部附近。
  check('chapter-chip-navigates', await page.locator('#chapter-neuron').evaluate((el) => document.activeElement === el)
    && (await page.locator('#chapter-neuron').boundingBox()).y < 120)

  // ---------- 展开：内容常驻、过渡中不折行不溢出、页脚主题行位置不变 ----------
  await sidebarTrigger.evaluate(el => { window.__toggle = el })
  // 展开过渡期间逐帧采样：宽度动画中目录始终挂载，行高不折行，页面没有横向滚动条。
  await page.evaluate(() => {
    window.__expandFrames = []
    const sample = () => {
      const gapEl = document.querySelector('[data-slot="sidebar-gap"]')
      const content = document.querySelector('[data-slot="sidebar-content"]')
      const doc = document.documentElement
      const links = [...content.querySelectorAll('a')]
      window.__expandFrames.push({
        width: Math.round(gapEl.getBoundingClientRect().width),
        links: links.length,
        tallest: links.length ? Math.max(...links.map(a => Math.round(a.getBoundingClientRect().height))) : 0,
        navX: content.scrollWidth > content.clientWidth + 1,
        navLeft: Math.round(content.scrollLeft),
        docX: doc.scrollWidth > window.innerWidth,
      })
      if (window.__expandSampling) requestAnimationFrame(sample)
    }
    window.__expandSampling = true
    requestAnimationFrame(sample)
  })
  await sidebarTrigger.click()
  // 宽度有 200ms 过渡，等它停稳再量。
  await settleSidebar(SIDEBAR_EXPANDED)
  const expandFrames = await page.evaluate(() => { window.__expandSampling = false; return window.__expandFrames })
  const narrowFrames = expandFrames.filter((f) => f.width > SIDEBAR_COLLAPSED + 1 && f.width < SIDEBAR_EXPANDED - 1)
  // 目录内容不随宽度过渡卸载：每一帧都挂着全部章节 + 步骤链接。
  check('expand-keeps-content-mounted', narrowFrames.length > 0 && narrowFrames.every((f) => f.links === NAV_LINKS), narrowFrames)
  // 步骤多时目录在纵向本来就比视口高，允许纵向滚动；这里只要求页面没有横向滚动条，
  // 目录也没有被横向滚走（过渡早期面板还很窄，子菜单的内边距会短暂溢出被 overflow 裁掉，
  // 滚动条本身由官方 no-scrollbar 隐藏，停稳后整行仍不会超出面板 —— 见 expanded-no-horizontal-scrollbars）。
  check('expand-no-horizontal-scrollbars', expandFrames.every((f) => !f.docX && f.navLeft === 0), expandFrames.filter((f) => f.docX || f.navLeft !== 0))
  // 过渡中行高不超过展开态的 32px：标题用 truncate 单行显示，不会折行。
  check('expand-no-wrapped-rows', expandFrames.every((f) => f.tallest <= 32), expandFrames.filter((f) => f.tallest > 32))
  const expandedRows = await footerMetrics()
  check('control-insets-equal-expanded', evenFooter(expandedRows), expandedRows)
  check('theme-row-at-bottom-expanded', expandedRows.count === 1 && expandedRows.rowAtBottom && expandedRows.inside, expandedRows)
  // 展开态不显示 Tooltip（官方 hidden 条件），也没有原生 title：悬停章节行与主题行都不出现浮层。
  await page.locator('[data-scene-chip="0"]').hover()
  await page.waitForTimeout(220)
  const expandedTooltipState = {
    visible: await visibleTooltips(),
    nativeTitles: await page.evaluate(() => [...document.querySelectorAll('[data-scene-chip], [data-theme-toggle], [data-brand]')]
      .filter((el) => el.hasAttribute('title')).length),
  }
  check('expanded-no-tooltip', expandedTooltipState.visible.length === 0 && expandedTooltipState.nativeTitles === 0, expandedTooltipState)
  await page.mouse.move(700, 300)
  // 展开后主题切换和展开/收起一样，是整行图标按钮；页面里不再有滑动开关。
  const themeButton = page.getByRole('button', { name: '切换到浅色主题' })
  check('expanded-theme-button', await themeButton.isVisible() && await page.getByRole('switch').count() === 0)
  await themeButton.click()
  check('theme-button-toggles', await page.evaluate(() => !document.documentElement.classList.contains('dark')))
  check('theme-button-icon-updates', await page.getByRole('button', { name: '切换到深色主题' }).isVisible())
  await page.getByRole('button', { name: '切换到深色主题' }).click()
  check('theme-button-back', await page.evaluate(() => document.documentElement.classList.contains('dark')))
  const expandedText = await page.locator('[data-slot="sidebar-container"]').innerText()
  check('expanded-hides-position-text', !expandedText.includes('当前位置'), expandedText)
  // 展开态是章节目录：主分组里每节一个章节链接（href 指向 #chapter-…），加上全部步骤链接。
  const chapterLinks = await page.locator('[data-nav="main"] a[href^="#chapter-"]').count()
  const stepLinks = await page.locator('[data-nav="main"] a[href^="#step-"]').count()
  check('expanded-lists-chapters', chapterLinks === CHAPTERS && stepLinks === TOTAL, { chapterLinks, stepLinks })
  await jump('step-neuron-andor')
  check('expanded-active-step-after-jump', await active() === '#step-neuron-andor')
  // 同一个触发器节点负责展开/收起，键盘焦点留在它上面。
  check('toggle-same-node', await sidebarTrigger.evaluate(el => el === window.__toggle))
  await sidebarTrigger.click()
  await settleSidebar(SIDEBAR_COLLAPSED)
  check('toggle-focus-restored', await sidebarTrigger.evaluate(el => el === document.activeElement))

  // 较窄的视口下展开侧栏，正文变窄也不能出现页面横向滚动条。
  for (const width of [1100, 900]) {
    await page.setViewportSize({ width, height: 900 })
    await setSidebar(true)
    await settleSidebar(SIDEBAR_EXPANDED)
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    check(`no-page-scrollbar-when-expanded-at-${width}`, !pageOverflow, await page.evaluate(() => `${document.documentElement.scrollWidth}/${window.innerWidth}`))
    await setSidebar(false)
    await settleSidebar(SIDEBAR_COLLAPSED)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const collapsedWidth = Math.round((await gap().boundingBox()).width)

  // ---------- 历史步骤：图与两张照片 ----------
  await jump('step-neuron-mcculloch')
  // 图上的符号也用公式排版：变量斜体（KaTeX_Math），数字和标点正体（KaTeX_Main）。
  const fig = await page.locator('svg[aria-label="神经元模型"]').evaluate(svg => ({
    text: svg.textContent,
    mathSpans: [...svg.querySelectorAll('tspan')].filter(t => t.getAttribute('font-family')?.includes('KaTeX_Math')).length,
    mainSpans: [...svg.querySelectorAll('tspan')].filter(t => t.getAttribute('font-family')?.includes('KaTeX_Main')).length,
  }))
  check('neuron-figure-redrawn', fig.text.includes('Σ') && fig.text.includes('先求加权和') && !fig.text.includes('ⱼ') && !fig.text.includes('神经元')
    && fig.mathSpans >= 6 && fig.mainSpans >= 4, fig)
  await page.screenshot({ path: path.join(out, '02-neuron-figure.png') })

  // ---------- 正文宽度：左右两条边缘、键盘、拖动、记忆 ----------
  check('resize-default', await handle.getAttribute('aria-valuenow') === '900' && near((await column.boundingBox()).width, 900, 1), await handle.getAttribute('aria-valuenow'))
  check('resize-aria', await handle.getAttribute('aria-orientation') === 'vertical' && await handle.getAttribute('aria-valuemin') === '560' && await handle.getAttribute('aria-valuemax') === '1400')
  // 顶栏的竖分隔线也是 role=separator；正文调宽手柄按 aria-label 区分，仍然正好两条。
  check('resize-two-handles', await page.locator('[role="separator"][aria-label^="调整正文宽度"]').count() === 2,
    await page.locator('[role="separator"][aria-label^="调整正文宽度"]').count())
  // 指示条默认不可见，指针进入边缘时出现（有淡入过渡，等结束再判断）；没有灰色线。
  check('resize-no-grey-line', await page.locator('[data-resize-line]').count() === 0)
  const glowOpacity = async (side, expected) => {
    try {
      await page.waitForFunction(([sel, v]) => getComputedStyle(document.querySelector(sel)).opacity === v, [`[data-side="${side}"] [data-resize-glow]`, expected], { timeout: 1500 })
      return true
    } catch {
      return false
    }
  }
  check('resize-handle-hidden-by-default', await glowOpacity('right', '0') && await glowOpacity('left', '0'))
  const edge = await handle.boundingBox()
  await page.mouse.move(edge.x + edge.width / 2, 450)
  check('resize-handle-visible-on-edge', await glowOpacity('right', '1'))
  const lineY = await page.locator('[data-side="right"]').evaluate(el => Number.parseFloat(el.style.getPropertyValue('--line-y')))
  check('resize-glow-follows-pointer', near(edge.y + lineY, 450, 2), { lineY, top: edge.y })
  const glowStyle = await page.locator('[data-side="right"] [data-resize-glow]').evaluate(el => getComputedStyle(el).backgroundImage)
  // 两端透明、中间 16px 实心，向两侧各渐隐 28px（浏览器把 transparent 报告成 rgba(0, 0, 0, 0)）。
  const stops = [...glowStyle.matchAll(/([\d.]+)px/g)].map(m => Number(m[1]))
  check('resize-glow-fades-at-both-ends', (glowStyle.match(/rgba\(0, 0, 0, 0\)/g) ?? []).length === 2
    && stops.length === 4 && near(stops[1] - stops[0], 28, 1) && near(stops[2] - stops[1], 16, 1) && near(stops[3] - stops[2], 28, 1), { glowStyle, stops })
  await page.mouse.move(700, 400)
  check('resize-handle-hides-again', await glowOpacity('right', '0'))
  await handle.focus()
  await page.keyboard.press('ArrowLeft')
  check('resize-keyboard-step', await handle.getAttribute('aria-valuenow') === '860', await handle.getAttribute('aria-valuenow'))
  await page.keyboard.press('End')
  // 目标 1400 时正文列被可用宽度限制：视口 − 侧栏 − 两侧手柄槽（各 24px）。
  const maxColumn = 1440 - collapsedWidth - 48
  check('resize-keyboard-max', await handle.getAttribute('aria-valuenow') === '1400' && near((await column.boundingBox()).width, maxColumn, 1), [await handle.getAttribute('aria-valuenow'), (await column.boundingBox()).width, maxColumn])
  await page.keyboard.press('Home')
  check('resize-keyboard-min', await handle.getAttribute('aria-valuenow') === '560' && near((await column.boundingBox()).width, 560, 1), [await handle.getAttribute('aria-valuenow'), (await column.boundingBox()).width])
  // 手柄是整条右缘，取视口内的一点按下。
  const grip = await handle.boundingBox()
  const gripX = grip.x + grip.width / 2
  const gripY = Math.max(grip.y + 4, Math.min(450, grip.y + grip.height - 4))
  await page.mouse.move(gripX, gripY)
  await page.mouse.down()
  await page.mouse.move(gripX + 100, gripY, { steps: 6 })
  check('resize-drag-live', await handle.getAttribute('aria-valuenow') === '760' && await page.evaluate(() => document.body.classList.contains('is-resizing-content')), await handle.getAttribute('aria-valuenow'))
  await page.mouse.up()
  check('resize-drag-released', !(await page.evaluate(() => document.body.classList.contains('is-resizing-content'))))
  // 左侧边缘同样可拖：向左拖是加宽。
  await page.keyboard.press('Home')
  const left = await handleLeft.boundingBox()
  const leftX = left.x + left.width / 2
  const leftY = Math.max(left.y + 4, Math.min(450, left.y + left.height - 4))
  await page.mouse.move(leftX, leftY)
  await page.mouse.down()
  await page.mouse.move(leftX - 60, leftY, { steps: 6 })
  check('resize-left-handle-drag', await handleLeft.getAttribute('aria-valuenow') === '680', await handleLeft.getAttribute('aria-valuenow'))
  await page.mouse.up()
  await page.keyboard.press('Enter')
  check('resize-reset', await handle.getAttribute('aria-valuenow') === '900')
  await setContentWidth(1120)
  await page.reload()
  await page.waitForFunction((n) => document.querySelectorAll('[data-step]').length === n, BLOCKS)
  check('resize-persisted', await handle.getAttribute('aria-valuenow') === '1120', await handle.getAttribute('aria-valuenow'))
  await page.evaluate(() => localStorage.removeItem('ai-learning-content-width'))
  await page.reload()
  await page.waitForFunction((n) => document.querySelectorAll('[data-step]').length === n, BLOCKS)
  check('resize-default-after-clear', await handle.getAttribute('aria-valuenow') === '900')

  // ---------- 演示：预设、真值表、代码身份 ----------
  await jump('step-neuron-andor')
  // 真值表第一列是对错标记，y 是第五列。
  const outputs = () => demo.locator('table.truth tbody tr').evaluateAll(rows => rows.map(row => row.cells[4].textContent).join(''))
  /**
   * 神经元演示的派生状态：画布权重、真值表（数值、目标列、对错标记）、输入空间里的目标点/红圈/虚线圈、预设选中态与分组。
   * 预设切换后这些必须一起变；旧实现在挂载时创建的回调里读到旧目标，真值表数值变了，目标列和 ✗/红圈还停在上一组。
   */
  const neuronState = () => demo.evaluate((step) => {
    const net = step.querySelector('canvas').__net
    const weights = net.readWeights()
    // 画布旋钮实际画出来的数（shown）：模型权重与画面读数必须一致。
    const shown = {
      w1: net.edgeIndex[0][0].shown,
      w2: net.edgeIndex[0][1].shown,
      b: net.units[0][0].bShown,
    }
    const rows = [...step.querySelectorAll('table.truth tbody tr')].map((row) => ({
      cells: [...row.cells].map((cell) => cell.textContent.trim()),
      mismatch: row.getAttribute('data-mismatch') === 'true',
    }))
    const plot = step.querySelector('svg[aria-label="输入空间与分界直线"]')
    const dots = [...plot.querySelectorAll('circle[data-target]')].map((el) => {
      const index = el.getAttribute('data-point-index')
      const ring = plot.querySelector(`[data-mismatch="true"][data-point-index="${index}"]`)
      return {
        index: Number(index),
        target: Number(el.getAttribute('data-target')),
        out: Number(el.getAttribute('data-out')),
        fill: getComputedStyle(el).fill,
        stroke: getComputedStyle(el).stroke,
        mismatch: !!ring,
        mismatchStroke: ring ? getComputedStyle(ring).stroke : null,
      }
    })
    const currents = [...plot.querySelectorAll('[data-current="true"]')].map((el) => ({
      index: Number(el.getAttribute('data-point-index')),
      stroke: getComputedStyle(el).stroke,
      dash: el.getAttribute('stroke-dasharray'),
    }))
    const footer = step.querySelector('[data-demo-card="input-space"] [data-slot="card-footer"]')
    const swatch = (name) => {
      const el = footer?.querySelector(`[data-legend-swatch="${name}"]`)
      if (!el) return null
      const s = getComputedStyle(el)
      return { background: s.backgroundColor, border: s.borderTopColor, borderStyle: s.borderTopStyle }
    }
    const preset = (name) => {
      const el = step.querySelector(`button[data-preset="${name}"]`)
      return { variant: el.getAttribute('data-variant'), pressed: el.getAttribute('aria-pressed') }
    }
    const play = step.querySelector('button[aria-label="播放前向计算动画"]')
    const group = step.querySelector('[data-slot="button-group"]')
    return {
      weights: { w1: weights.W[0][0], w2: weights.W[0][1], b: weights.b[0][0] },
      shown,
      rows,
      out: rows.map((row) => row.cells[4]).join(''),
      target: rows.map((row) => row.cells[5]).join(''),
      mismatchRows: rows.filter((row) => row.mismatch).length,
      mismatchDots: plot.querySelectorAll('[data-mismatch="true"]').length,
      dots,
      currents,
      legend: {
        text: footer?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        target1: swatch('target-1'),
        target0: swatch('target-0'),
        mismatch: swatch('mismatch'),
        current: swatch('current'),
      },
      allOk: rows.length === 4 && rows.every((row) => row.cells[0] === '与目标相符' && !row.mismatch),
      presetAnd: preset('AND'),
      presetOr: preset('OR'),
      groupButtons: group ? [...group.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
      playInGroup: !!play?.closest('[data-slot="button-group"]'),
      playVariant: play?.getAttribute('data-variant'),
      playPressed: play?.getAttribute('aria-pressed'),
    }
  })
  /** 等预设切换落到底：按钮选中且画布偏置到位（AND −1.5、OR −0.5）。 */
  const waitPreset = (name, bias) => page.waitForFunction(([preset, b]) => {
    const step = document.querySelector('#step-neuron-andor')
    const btn = step.querySelector(`button[data-preset="${preset}"]`)
    const w = step.querySelector('canvas').__net.readWeights()
    return btn?.getAttribute('aria-pressed') === 'true' && Math.abs(w.b[0][0] - b) < 1e-9
  }, [name, bias])
  // 主题 token 的实际颜色：点、圆环、图例与文字对比度的断言只和它们比较，不写死颜色值。
  const palette = await resolvePalette('--target', '--panel', '--destructive', '--fg', '--muted-foreground', '--muted', '--background', '--secondary', '--line')
  const targetFills = (state) => state.dots.map((d) => d.fill)

  // 初始画面由步骤 setup 载入 AND：画布、真值表数值、目标列、对错标记、输入空间与按钮选中态必须一致。
  const and0 = await neuronState()
  check('and-truth-table', await outputs() === '0001', await outputs())
  check('and-preset-synced', near(and0.weights.w1, 1, 1e-9) && near(and0.weights.w2, 1, 1e-9) && near(and0.weights.b, -1.5, 1e-9)
    && near(and0.shown.w1, 1, 1e-9) && near(and0.shown.w2, 1, 1e-9) && near(and0.shown.b, -1.5, 1e-9)
    && and0.target === '0001' && and0.out === '0001' && and0.mismatchRows === 0 && and0.mismatchDots === 0 && and0.allOk, and0)
  check('and-preset-selected', and0.presetAnd.pressed === 'true' && and0.presetAnd.variant === 'default'
    && and0.presetOr.pressed === 'false' && and0.presetOr.variant === 'outline', [and0.presetAnd, and0.presetOr])
  // 输入空间点按目标值编码：AND 的目标是 0001 → 只有 (1,1) 是实心目标色，其余空心；圆环、图例与图里一一对应。
  check('neuron-input-space-target-encoding', and0.dots.map((d) => d.index).join() === '0,1,2,3'
    && and0.dots.map((d) => d.target).join('') === '0001'
    && and0.dots.map((d) => d.out).join('') === '0001'
    && and0.dots.every((d) => d.stroke === palette['--target'].stroke && !d.mismatch)
    && and0.dots[3].fill === palette['--target'].fill
    && and0.dots.slice(0, 3).every((d) => d.fill === palette['--panel'].fill)
    && and0.dots[3].fill !== and0.dots[0].fill
    && and0.currents.length === 1 && and0.currents[0].index === 2 && and0.currents[0].dash === '3 3'
    && and0.currents[0].stroke === palette['--fg'].stroke
    && ['目标 1', '目标 0', '与目标不符', '当前样本'].every((text) => and0.legend.text.includes(text))
    && and0.legend.target1?.background === palette['--target'].background
    && and0.legend.target0?.background === palette['--panel'].background
    && and0.legend.target0?.border === palette['--target'].border
    && and0.legend.mismatch?.border === palette['--destructive'].border
    && and0.legend.current?.border === palette['--fg'].border
    && and0.legend.current?.borderStyle === 'dashed', { dots: and0.dots, currents: and0.currents, legend: and0.legend })
  // 预设成组、播放独立：组里只有两个预设，图标播放按钮在组外，且播放不是选中态。
  check('preset-group-separate-from-play', and0.groupButtons.join() === '载入 AND,载入 OR' && !and0.playInGroup
    && and0.playVariant === 'outline' && and0.playPressed === null,
    { groupButtons: and0.groupButtons, playInGroup: and0.playInGroup, playVariant: and0.playVariant, playPressed: and0.playPressed })

  await button('载入 OR').click()
  await waitPreset('OR', -0.5)
  check('or-truth-table', await outputs() === '0111', await outputs())
  const orState = await neuronState()
  check('or-preset-synced', near(orState.weights.w1, 1, 1e-9) && near(orState.weights.w2, 1, 1e-9) && near(orState.weights.b, -0.5, 1e-9)
    && near(orState.shown.b, -0.5, 1e-9)
    && orState.target === '0111' && orState.out === '0111' && orState.mismatchRows === 0 && orState.mismatchDots === 0 && orState.allOk, orState)
  // OR 的目标是 0111 → 三个实心目标色点，只有 (0,0) 是空心；点颜色跟着目标变，而不是跟着当前输出。
  check('neuron-input-space-target-encoding-or', orState.dots.map((d) => d.target).join('') === '0111'
    && orState.dots.filter((d) => d.fill === palette['--target'].fill).length === 3
    && orState.dots[0].fill === palette['--panel'].fill
    && orState.dots.slice(1).every((d) => d.fill === palette['--target'].fill)
    && orState.dots.every((d) => d.stroke === palette['--target'].stroke && !d.mismatch)
    && orState.currents.length === 1 && orState.currents[0].index === 2, orState.dots)
  check('or-preset-selected', orState.presetOr.pressed === 'true' && orState.presetOr.variant === 'default'
    && orState.presetAnd.pressed === 'false' && orState.presetAnd.variant === 'outline', [orState.presetOr, orState.presetAnd])

  await button('载入 AND').click()
  await waitPreset('AND', -1.5)
  const andAgain = await neuronState()
  check('and-preset-reload-synced', near(andAgain.weights.b, -1.5, 1e-9) && andAgain.target === '0001' && andAgain.out === '0001'
    && near(andAgain.shown.b, -1.5, 1e-9)
    && andAgain.mismatchRows === 0 && andAgain.mismatchDots === 0 && andAgain.allOk
    && andAgain.presetAnd.pressed === 'true' && andAgain.presetAnd.variant === 'default'
    && andAgain.presetOr.pressed === 'false' && andAgain.presetOr.variant === 'outline', andAgain)

  // 手动拖旋钮：目标仍是最近载入的 AND，选中态清空；对错标记按新权重重算（w₁=2、w₂=1、w₀=−1.5 时只有 (1,0) 跑偏）。
  await turnKnob('knob', 0, 1)
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-neuron-andor')
    return step.querySelector('button[data-preset="AND"]')?.getAttribute('aria-pressed') === 'false'
      && Math.abs(step.querySelector('canvas').__net.readWeights().W[0][0] - 2) < 0.01
  })
  const manual = await neuronState()
  check('manual-weight-keeps-target', near(manual.weights.w1, 2, 0.01) && near(manual.weights.w2, 1, 1e-9) && near(manual.weights.b, -1.5, 1e-9)
    && near(manual.shown.w1, 2, 0.01) && near(manual.shown.b, -1.5, 1e-9)
    && manual.target === '0001' && manual.out === '0011' && manual.mismatchRows === 1 && manual.mismatchDots === 1
    && manual.rows[2].mismatch && manual.rows[2].cells[0] === '与目标不符'
    && manual.presetAnd.pressed === 'false' && manual.presetAnd.variant === 'outline'
    && manual.presetOr.pressed === 'false' && manual.presetOr.variant === 'outline', manual)
  // 把权重拖坏后：(1,0) 的当前输出变成 1，但目标仍是 0 → 点仍是空心目标色，红圈出现；点颜色不随当前输出变化。
  check('neuron-target-colors-stay-when-output-changes', manual.dots.map((d) => d.target).join('') === '0001'
    && manual.dots.map((d) => d.out).join('') === '0011'
    && manual.dots[2].out === 1 && manual.dots[2].target === 0
    && manual.dots[2].fill === palette['--panel'].fill
    && manual.dots[2].fill !== palette['--target'].fill
    && manual.dots[3].fill === palette['--target'].fill
    && targetFills(manual).join('|') === targetFills(and0).join('|')
    && manual.dots[2].mismatch && !manual.dots[3].mismatch
    && manual.dots[2].mismatchStroke === palette['--destructive'].stroke
    && manual.dots.filter((d) => d.mismatch).length === 1
    && manual.currents.length === 1 && manual.currents[0].index === 2
    && manual.legend.mismatch?.border === palette['--destructive'].border, { dots: manual.dots, currents: manual.currents })
  await button('载入 AND').click()
  await waitPreset('AND', -1.5)

  // 半加器已删除：这一节只有与/或两个预设；真值表带对错列与目标列，和感知机演示一致。
  check('halfadder-removed', await page.locator('#step-neuron-halfadder').count() === 0
    && await demo.getByRole('button', { name: '载入 进位' }).count() === 0
    && await demo.locator('table.truth thead th').count() === 6)
  // 这一步不展示代码，也不提供单步控制条；预设成组，图标播放按钮独立，仍在同一排。
  check('no-code-panel', await demo.locator('[data-slot="code-block"]').count() === 0)
  check('no-step-controls', await demo.getByRole('button', { name: '重置' }).count() === 0
    && await demo.getByRole('button', { name: '上一行' }).count() === 0
    && await demo.getByRole('button', { name: '下一行' }).count() === 0
    && await demo.getByRole('button', { name: '自动执行' }).count() === 0)
  const playButton = button('播放前向计算动画')
  const row = async name => (await button(name).boundingBox()).y
  check('play-button-icon-only', (await playButton.textContent()).trim() === '' && await playButton.locator('svg').count() === 1)
  check('play-button-in-top-row', near(await row('播放前向计算动画'), await row('载入 AND'), 1), [await row('播放前向计算动画'), await row('载入 AND')])
  // 演示的标记与正文一致：输入 x₁、x₂，输出 y，假输入 b；画布、真值表、输入空间图都用这一套，页面里不再出现 a₁、a₂、aⱼ、inⱼ。
  const demoLabels = await page.evaluate(() => {
    const step = document.querySelector('#step-neuron-andor')
    const canvas = step.querySelector('canvas')
    const headers = [...step.querySelectorAll('table.truth thead th')].map(th => th.textContent.trim())
    const axis = [...step.querySelectorAll('svg[aria-label="输入空间与分界直线"] text')].map(t => t.textContent.trim())
    return {
      inputs: canvas.__net.inputs.map(n => n.label), units: canvas.__net.units.flat().map(n => n.label), bias: canvas.__net.biasNode?.label ?? null, biasKnobs: canvas.__net.units.flat().filter(u => u.biasKnob).length,
      headers, axis, text: step.textContent,
    }
  })
  // 偏置画成神经元自带的旋钮（w_0），不再有假输入 b。
  check('demo-labels-match-principle', demoLabels.inputs.join(',') === 'x₁,x₂' && demoLabels.units.join(',') === 'y' && demoLabels.bias === null && demoLabels.biasKnobs === 1
    && demoLabels.headers.slice(1).join(',') === 'x₁,x₂,in,y,目标'
    && demoLabels.axis.includes('x₁') && demoLabels.axis.includes('x₂') && !/a₁|a₂|aⱼ|inⱼ/.test(demoLabels.text), demoLabels)
  // 正文不再包含属于讲义的三段内容。
  const stepText = await demo.locator('.typeset.typeset-docs').innerText()
  check('step-body-is-lean', !stepText.includes('前向计算分两行执行') && stepText.includes('记号'), stepText)
  // 第 1 条文案反馈：删掉"演示中…"的元描述和复述权重取值的看图说话，改成从"一个神经元能不能算逻辑运算"起句的引语；
  // 节末改成"哪种划分对应与/或"的一句原理说明，不再复述图上的权重数值。
  check('andor-copy-plain', stepText.includes('一个神经元能不能算逻辑运算')
    && !stepText.includes('演示中两个输入') && !stepText.includes('权重与偏置可调')
    && !stepText.includes('仅当两个输入均为 1') && !stepText.includes('任一输入为 1 时')
    && stepText.includes('单独划到输出 1 的一侧'), stepText)
  // 原理内容常驻正文，紧跟记号段落之后；节末不再有可折叠的"原理"面板。
  check('no-collapsible-principle', await page.getByRole('button', { name: '原理' }).count() === 0)
  const principleOrder = await page.evaluate(() => {
    const blocks = [...document.querySelectorAll('#step-neuron-andor .typeset.typeset-docs > *')]
    const index = text => blocks.findIndex(el => el.textContent.includes(text))
    return { notation: index('记号'), formula: index('的计算分为两步'), drag: index('改变权重与偏置') }
  })
  check('principle-below-notation', principleOrder.notation >= 0 && principleOrder.formula > principleOrder.notation
    && principleOrder.drag > principleOrder.formula, principleOrder)
  check('principle-always-visible', await demo.locator('.typeset.typeset-docs .katex-display').count() === 2
    && await demo.locator('.typeset.typeset-docs .katex-display').first().isVisible())
  check('no-keyboard-parameter-panel', await demo.locator('details').count() === 0 && await demo.getByRole('spinbutton').count() === 0 && await demo.getByRole('switch').count() === 0)

  // ---------- 公式：渲染器和样式必须同版本，否则上下标会保持正文字号 ----------
  await page.locator('.typeset.typeset-docs .katex-display').first().waitFor()
  const formulas = await page.evaluate(() => {
    const px = el => parseFloat(getComputedStyle(el).fontSize)
    const ratios = []
    for (const katexEl of document.querySelectorAll('.katex')) {
      const base = katexEl.querySelector('.base') ?? katexEl
      for (const script of katexEl.querySelectorAll('.msupsub')) {
        const sized = script.querySelector('.katex-sizing, .mtight')
        if (sized) ratios.push(+(px(sized) / px(base)).toFixed(3))
      }
    }
    return {
      count: document.querySelectorAll('.katex').length,
      scripts: ratios.length,
      worst: ratios.length ? Math.max(...ratios) : null,
      best: ratios.length ? Math.min(...ratios) : null,
      legacy: document.querySelectorAll('.katex .sizing').length,
      errors: document.querySelectorAll('.katex-error').length,
      mathmlVisible: [...document.querySelectorAll('.katex-mathml')].some(el => el.getBoundingClientRect().width > 1.5),
      rawDollar: [...document.querySelectorAll('.typeset.typeset-docs')].some(el => el.textContent.includes('$')),
    }
  })
  check('formulas-rendered', formulas.count >= 14, formulas)
  check('formula-subscripts-scaled', formulas.scripts > 0 && formulas.worst < 0.85 && formulas.best > 0.4, formulas)
  check('formula-no-legacy-class', formulas.legacy === 0, formulas)
  check('formula-no-parse-errors', formulas.errors === 0, formulas)
  check('formula-mathml-hidden', formulas.mathmlVisible === false, formulas)
  check('no-unrendered-math', formulas.rawDollar === false, formulas)
  // 独立公式不出现垂直滚动条：KaTeX 的 strut 会让内容高出容器几像素，
  // overflow-x 会把 overflow-y 隐式变成 auto，必须显式关掉。
  const formulaScroll = await page.evaluate(() => [...document.querySelectorAll('.typeset.typeset-docs .katex-display')].map(el => ({
    overflowY: getComputedStyle(el).overflowY,
    overflowsX: el.scrollWidth > el.clientWidth + 1,
  })))
  check('formula-no-vertical-scrollbar', formulaScroll.length > 0 && formulaScroll.every(f => f.overflowY === 'hidden'), formulaScroll)
  await page.locator('.typeset.typeset-docs .katex-display').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: path.join(out, '10-principle-formulas.png') })

  // ---------- 播放按钮：从头播放一遍前向计算，再按一次会重播 ----------
  await playButton.click()
  check('play-starts-pending', await net(el => el.__net.units[0][0].aKnown) === false)
  await settled()
  check('play-completes', await net(el => el.__net.units[0][0].aKnown) === true)
  await playButton.click()
  check('play-replays', await net(el => el.__net.units[0][0].aKnown) === false)
  await settled()

  // ---------- 输入滑动中途按下播放：语义输入与画面必须一致 ----------
  await clickSwitch(1)
  await page.waitForTimeout(80)
  const mid = await net(el => el.__net.inputs[1].shown)
  check('input-transition-smooth', mid > 0 && mid < 1, mid)
  await playButton.click()
  const synced = await net(el => ({ shown: el.__net.inputs[1].shown, target: el.__net.inputs[1].value }))
  check('play-settles-input', synced.shown === synced.target && synced.target === 1, synced)
  await settled()
  check('post-play-model-and-view-agree', await net(el => el.__net.inputs[1].shown === 1 && el.__net.units[0][0].shown === 1))

  // ---------- 布局：神经元在上，激活函数、二维图、真值表都在下方，互不遮挡 ----------
  const layout = await page.evaluate(() => {
    const step = document.querySelector('#step-neuron-andor')
    const box = sel => step.querySelector(sel).getBoundingClientRect()
    const canvas = box('canvas')
    const items = {
      panel: box('.activation-panel'),
      plot: box('svg[aria-label="输入空间与分界直线"]'),
      table: box('table.truth'),
    }
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const list = Object.values(items)
    const cards = [...step.querySelectorAll('.activation-panel, .activation-panel ~ section')].map(el => {
      const r = el.getBoundingClientRect()
      return { w: +r.width.toFixed(1), h: +r.height.toFixed(1) }
    })
    return {
      belowCanvas: list.every(b => b.top >= canvas.bottom - 1),
      noOverlap: !hit(items.panel, items.plot) && !hit(items.panel, items.table) && !hit(items.plot, items.table),
      panelPosition: getComputedStyle(step.querySelector('.activation-panel')).position,
      panelCount: step.querySelectorAll('.activation-panel').length,
      cards,
    }
  })
  check('panels-below-neuron', layout.belowCanvas, layout)
  check('panels-do-not-overlap', layout.noOverlap, layout)
  // 三张卡片一样大，且都是正方形。
  check('cards-square-and-equal', layout.cards.length === 3
    && layout.cards.every(c => near(c.w, c.h, 1.5))
    && Math.max(...layout.cards.map(c => c.w)) - Math.min(...layout.cards.map(c => c.w)) <= 1.5, layout.cards)
  check('no-activation-button', await button('查看激活函数').count() === 0)
  check('activation-panel-always-visible', layout.panelCount === 1 && layout.panelPosition === 'static'
    && await demo.locator('.activation-panel svg.function-plot').count() === 1, layout)
  // 悬停神经元不再弹出面板。
  const unitPoint = await point('unit')
  await page.mouse.move(unitPoint.x, unitPoint.y)
  await page.waitForTimeout(320)
  check('no-hover-panel', await demo.locator('.activation-panel').count() === 1, await demo.locator('.activation-panel').count())
  await page.screenshot({ path: path.join(out, '05-function-detail.png') })
  // 动画播放时面板每帧更新，但图表实例不应重建。
  const graphId = await demo.locator('[data-chart-instance]').getAttribute('data-chart-instance')
  await net(el => el.__net.opts.onInput(0, 1))
  await settled()
  check('chart-reuses-instance-through-animation', await demo.locator('[data-chart-instance]').getAttribute('data-chart-instance') === graphId)
  // 权重常驻标在旋钮下方。
  check('weights-labelled', await net(el => el.__net.opts.showWeights === true))
  // 二维图的坐标轴标记在窄栏里也清晰可读（按显示尺寸算，不小于 15 像素）。
  const axis = await page.evaluate(() => {
    const svg = document.querySelector('#step-neuron-andor svg[aria-label="输入空间与分界直线"]')
    const box = svg.getBoundingClientRect()
    const k = Math.min(box.width, box.height) / 300
    return [...svg.querySelectorAll('text')]
      .map(t => ({ text: t.textContent.trim(), px: +(parseFloat(getComputedStyle(t).fontSize) * k).toFixed(1) }))
      .filter(t => t.text === 'x₁' || t.text === 'x₂')
  })
  check('axis-labels-legible', axis.length === 2 && axis.every(t => t.px >= 15), axis)

  const labels = []
  for (const i of [0, 1]) {
    const knob = await point('knob', i)
    await page.mouse.move(knob.x, knob.y)
    await page.waitForTimeout(120)
    labels.push(await net(el => el.__net.hoverText))
  }
  check('distinct-weight-labels', labels[0] === 'w_{1}' && labels[1] === 'w_{2}', labels)
  // 画布上不再重复标注加权和，由激活函数卡片给出。
  check('no-unit-in-label', await net(el => el.__net.opts.showUnitIn === false))
  await turnKnob('knob', 0, 1)
  await turnKnob('knob', 1, 1)
  await turnKnob('bias', 0, 1)
  const weights = await net(el => ({ w: el.__net.readWeights().W[0], b: el.__net.readWeights().b[0] }))
  check('knobs-reach-limits', near(weights.w[0], 2, 0.01) && near(weights.w[1], 2, 0.01) && near(weights.b[0], 2, 0.01), weights)
  await ensureInputs([1, 1])
  // ---------- 激活函数面板：真实输入值与坐标范围 ----------
  check('plot-uses-real-input', (await demo.locator('[data-activation-readout]').textContent()).includes('in = 6.00'), await demo.locator('[data-activation-readout]').textContent())
  check('plot-expands-domain', (await demo.locator('.activation-plot .x.axis').textContent()).includes('6'))
  // 激活函数图（function-plot）的刻度、轴线、网格都不能用近黑/表面色：刻度文字用 --muted-foreground，
  // 轴线（.domain）用 --muted-foreground 且不能是库自带的 opacity=0.1，网格线用 --border 且至少 0.3 不透明度。
  const activationAxes = await demo.evaluate((step) => {
    const plot = step.querySelector('.activation-plot .function-plot')
    const read = (el) => {
      const s = getComputedStyle(el)
      return { fill: s.fill, stroke: s.stroke, opacity: Number(s.opacity) }
    }
    return {
      ticks: [...(plot?.querySelectorAll('.tick text') ?? [])].map((el) => ({ text: el.textContent.trim(), ...read(el) })),
      domain: plot?.querySelector('.axis .domain') ? read(plot.querySelector('.axis .domain')) : null,
      grid: [...(plot?.querySelectorAll('.tick line') ?? [])].slice(0, 4).map(read),
    }
  })
  const textFills = [palette['--muted-foreground'].fill, palette['--fg'].fill]
  const axisStrokes = [palette['--muted-foreground'].stroke, palette['--fg'].stroke]
  const gridStrokes = [palette['--line'].stroke, palette['--muted-foreground'].stroke, palette['--fg'].stroke]
  check('activation-plot-axes-readable', activationAxes.ticks.length >= 4
    && activationAxes.ticks.every((t) => textFills.includes(t.fill))
    && activationAxes.domain && axisStrokes.includes(activationAxes.domain.stroke) && activationAxes.domain.opacity >= 0.3
    && activationAxes.grid.length > 0 && activationAxes.grid.every((g) => g.opacity >= 0.3 && gridStrokes.includes(g.stroke)), activationAxes)
  await button('载入 AND').click()

  // ---------- 演示随正文宽度等比放大 ----------
  const measure = async () => {
    await page.waitForTimeout(220)
    return page.evaluate(() => {
      const block = document.querySelector('#step-neuron-andor [data-playback-status]')
      const canvasEl = block.querySelector('canvas')
      const panel = block.querySelector('.activation-panel')
      const plot = block.querySelector('svg[aria-label="输入空间与分界直线"]')
      const table = block.querySelector('table.truth')
      return {
        column: document.querySelector('.resizable-content-column').getBoundingClientRect().width,
        // 演示容器的内容区：外框边框 2px + 内边距 32px
        demo: block.querySelector('.demo-container > *').getBoundingClientRect().width,
        canvas: canvasEl.getBoundingClientRect().width,
        panel: panel.getBoundingClientRect().width,
        plot: plot.getBoundingClientRect().width,
        panelTop: panel.getBoundingClientRect().top,
        canvasBottom: canvasEl.getBoundingClientRect().bottom,
        font: parseFloat(getComputedStyle(table).fontSize),
        overflow: document.documentElement.scrollWidth <= innerWidth + 1,
      }
    })
  }
  const sizes = {}
  for (const width of [560, 900, 1400]) {
    if (width === 1400) await page.setViewportSize({ width: 1920, height: 1080 })
    await setContentWidth(width)
    sizes[width] = await measure()
    check(`no-overflow-at-${width}`, sizes[width].overflow, sizes[width])
  }
  check('demo-scales-with-width', sizes[560].canvas < sizes[900].canvas && sizes[900].canvas < sizes[1400].canvas, sizes)
  check('demo-widths-match-column', [560, 900, 1400].every(w => near(sizes[w].demo, sizes[w].column - 98, 2)), sizes)
  check('bottom-panels-scale', sizes[560].panel < sizes[900].panel && sizes[900].panel < sizes[1400].panel, sizes)
  check('table-font-scales', near(sizes[560].font, 13, 0.3) && near(sizes[900].font, 13.6, 0.5) && near(sizes[1400].font, 18, 0.3), sizes)
  check('panels-stay-below-canvas', [560, 900, 1400].every(w => sizes[w].panelTop >= sizes[w].canvasBottom - 1), sizes)
  await page.setViewportSize({ width: 1440, height: 900 })
  await setContentWidth(900)
  await jump('step-neuron-andor')
  await page.screenshot({ path: path.join(out, '06-demo-900.png') })

  // ---------- 下方小框卡片：统一 Card 槽位 + 最大化 / 还原 ----------
  const SN = 'step-neuron-andor'
  const neuronOrder = CARD_DEMOS[SN]
  const neuronBefore = await cardSnapshot(SN)
  // 纵向位置用内容坐标（docT）：点最大化按钮时 Playwright 会把按钮滚进视口，正文 scrollTop 会变。
  const neuronBox = Object.fromEntries(neuronBefore.cards.map((c) => [c.key, { ...c.rect, docT: c.docT }]))
  const inputSvgBefore = await demo.locator('[data-demo-card="input-space"] svg[aria-label="输入空间与分界直线"]').boundingBox()
  // 三张卡片都走原生 Card 槽位：Card(size=sm) → CardHeader（标题、副标题/读数、行尾 CardAction 按钮）→ CardContent。
  check('cards-use-native-slots', neuronBefore.cards.length === 3
    && neuronBefore.cards.map((c) => c.key).join() === neuronOrder.join()
    && neuronBefore.cards.every((c) => c.slots.card && c.slots.header && c.slots.title && c.slots.description && c.slots.action && c.slots.content
      && c.cardSize === 'sm' && c.sectionClass.includes('aspect-square')
      && c.cardClass.includes('bg-card') && c.cardClass.includes('rounded-xl') && c.cardClass.includes('ring-1') && c.cardClass.includes('shadow-xs')
      && c.button && c.button.hook === c.key && c.button.inAction && c.button.variant === 'ghost' && c.button.slot === 'button'
      && c.button.label === '最大化' && c.button.pressed === 'false' && c.button.icons === 1 && !!c.button.title),
    neuronBefore.cards.map((c) => ({ key: c.key, slots: c.slots, cardSize: c.cardSize, button: c.button })))
  // 三张卡的头部/主体/底栏对齐：相同的 Card 内边距、标题与副标题左对齐、CardContent 四边留白一致、底栏贴底。
  const [actCard, spaceCard, truthCard] = neuronBefore.cards
  check('cards-align-chrome', [actCard, spaceCard, truthCard].every((c) => near(c.rect.w, c.rect.h, 1.5)
      && near(c.header.l, c.rect.l, 1) && near(c.header.r, c.rect.r, 1) && near(c.header.t, c.rect.t + 16, 1)
      && near(c.title.l, c.rect.l + 16, 1) && near(c.description.l, c.rect.l + 16, 1)
      && near(c.action.r, c.rect.r - 16, 1) && near(c.action.t, c.rect.t + 16, 1)
      && near(c.content.l, c.rect.l, 1) && near(c.content.r, c.rect.r, 1) && near(c.content.t, c.header.b + 16, 1))
    // 激活函数卡片不再比其它卡片更靠左上：三张卡的标题、头部与内容起点相对卡片边缘完全一致。
    && near(actCard.title.l - actCard.rect.l, 16, 1) && near(spaceCard.title.l - spaceCard.rect.l, 16, 1) && near(truthCard.title.l - truthCard.rect.l, 16, 1)
    && near(actCard.title.t - actCard.rect.t, 16, 1.5) && near(spaceCard.title.t - spaceCard.rect.t, 16, 1.5) && near(truthCard.title.t - truthCard.rect.t, 16, 1.5)
    && near(actCard.header.t - actCard.rect.t, 16, 1) && near(spaceCard.header.t - spaceCard.rect.t, 16, 1) && near(truthCard.header.t - truthCard.rect.t, 16, 1)
    && near(actCard.header.h, spaceCard.header.h, 4) && near(spaceCard.header.h, truthCard.header.h, 4)
    && near(actCard.content.t - actCard.rect.t, spaceCard.content.t - spaceCard.rect.t, 4)
    && near(spaceCard.content.t - spaceCard.rect.t, truthCard.content.t - truthCard.rect.t, 4)
    && !!actCard.footer && !!spaceCard.footer && truthCard.footer === null
    && near(actCard.footer.l, actCard.rect.l, 1) && near(actCard.footer.t, actCard.content.b + 16, 1) && near(actCard.footer.b, actCard.rect.b - 16, 1)
    && near(spaceCard.footer.b, spaceCard.rect.b - 16, 1) && near(actCard.footer.b, spaceCard.footer.b, 1.5) && near(actCard.footer.h, spaceCard.footer.h, 5),
    neuronBefore.cards.map((c) => ({ key: c.key, rect: c.rect, header: c.header, title: c.title, description: c.description, action: c.action, content: c.content, footer: c.footer })))

  const neuronMaxButton = (key) => demo.locator(`[data-card-maximize="${key}"]`)
  // 点「输入空间」最大化：占满整行、保持方形、排到第一位；其它卡片仍是原来的方格，只有它处于最大化。
  await neuronMaxButton('input-space').click()
  await waitMaximized(SN, 'input-space')
  await page.waitForTimeout(120)
  const neuronMaxed = await cardSnapshot(SN)
  const maxedInput = neuronMaxed.cards.find((c) => c.key === 'input-space')
  const maxedOthers = neuronMaxed.cards.filter((c) => c.key !== 'input-space')
  const inputSvgAfter = await demo.locator('[data-demo-card="input-space"] svg[aria-label="输入空间与分界直线"]').boundingBox()
  check('card-maximize-full-row-square', neuronMaxed.cards.map((c) => c.key).join() === 'input-space,activation,truth-table'
    && neuronMaxed.cards.filter((c) => c.maximized).length === 1 && maxedInput.maximized
    && near(maxedInput.rect.w, neuronMaxed.grid.w, 1.5) && near(maxedInput.rect.h, maxedInput.rect.w, 1.5)
    && near(maxedInput.rect.l, neuronMaxed.grid.l, 1.5) && near(maxedInput.rect.t, neuronMaxed.grid.t, 1.5)
    && maxedInput.rect.t <= Math.min(...maxedOthers.map((c) => c.rect.t)) + 0.5
    && maxedOthers.every((c) => !c.maximized && near(c.rect.w, c.rect.h, 1.5)
      && near(c.rect.w, neuronBox[c.key].w, 1.5) && near(c.rect.h, neuronBox[c.key].h, 1.5))
    && maxedInput.button.label === '还原' && maxedInput.button.pressed === 'true'
    && maxedOthers.every((c) => c.button.label === '最大化' && c.button.pressed === 'false')
    && near(maxedInput.title.l, maxedInput.rect.l + 16, 1) && near(maxedInput.content.l, maxedInput.rect.l, 1),
    { grid: neuronMaxed.grid, cards: neuronMaxed.cards.map((c) => ({ key: c.key, max: c.maximized, rect: c.rect, button: c.button })) })
  check('card-maximize-chart-grows', inputSvgAfter.width > inputSvgBefore.width * 1.5 && inputSvgAfter.height > inputSvgBefore.height * 1.5,
    { before: inputSvgBefore, after: inputSvgAfter })
  // 再点一次还原：回到原来的方格位置与尺寸。
  await neuronMaxButton('input-space').click()
  await waitRestored(SN, neuronOrder)
  await page.waitForTimeout(120)
  const neuronRestored = await cardSnapshot(SN)
  const inputSvgRestored = await demo.locator('[data-demo-card="input-space"] svg[aria-label="输入空间与分界直线"]').boundingBox()
  check('card-maximize-restore', neuronRestored.cards.map((c) => c.key).join() === neuronOrder.join()
    && neuronRestored.cards.every((c) => !c.maximized && near(c.rect.w, neuronBox[c.key].w, 1.5) && near(c.rect.h, neuronBox[c.key].h, 1.5)
      && near(c.rect.l, neuronBox[c.key].l, 1.5) && near(c.docT, neuronBox[c.key].docT, 1.5)
      && c.button.label === '最大化' && c.button.pressed === 'false')
    && near(inputSvgRestored.width, inputSvgBefore.width, 2) && near(inputSvgRestored.height, inputSvgBefore.height, 2),
    { scrollTop: neuronRestored.scrollTop, cards: neuronRestored.cards.map((c) => ({ key: c.key, rect: c.rect, docT: c.docT, expectDocT: neuronBox[c.key].docT, button: c.button })), svg: inputSvgRestored })

  // 最大化状态属于演示组件的本地 state：切预设不重置；点另一张的最大化按钮时，前一张自动还原。
  await neuronMaxButton('input-space').click()
  await waitMaximized(SN, 'input-space')
  await button('载入 OR').click()
  await waitPreset('OR', -0.5)
  await page.waitForTimeout(120)
  const withPreset = await cardSnapshot(SN)
  check('card-maximize-keeps-preset', withPreset.cards.map((c) => c.key).join() === 'input-space,activation,truth-table'
    && withPreset.cards.filter((c) => c.maximized).length === 1 && withPreset.cards[0].key === 'input-space'
    && near(withPreset.cards[0].rect.w, withPreset.grid.w, 1.5) && near(withPreset.cards[0].rect.h, withPreset.cards[0].rect.w, 1.5)
    && withPreset.cards[0].button.label === '还原',
    withPreset.cards.map((c) => ({ key: c.key, max: c.maximized, rect: c.rect, label: c.button.label })))
  /** 激活函数图表：量外框与里面 function-plot 的 SVG，确认最大化时重新测量并重绘。 */
  const chartMetrics = () => demo.locator('[data-chart-instance]').evaluate((el) => {
    const r = el.getBoundingClientRect()
    const s = el.querySelector('svg')?.getBoundingClientRect()
    return {
      id: el.getAttribute('data-chart-instance'),
      w: +r.width.toFixed(1), h: +r.height.toFixed(1),
      svgW: s ? +s.width.toFixed(1) : null, svgH: s ? +s.height.toFixed(1) : null,
    }
  })
  const chartBefore = await chartMetrics()
  await neuronMaxButton('activation').click()
  await waitMaximized(SN, 'activation')
  await page.waitForFunction(({ w, h, svgW, svgH }) => {
    const el = document.querySelector('#step-neuron-andor [data-chart-instance]')
    const r = el?.getBoundingClientRect()
    const svg = el?.querySelector('svg')?.getBoundingClientRect()
    return !!r && !!svg && r.width > w * 1.5 && r.height > h * 1.5 && svg.width > svgW * 1.5 && svg.height > svgH * 1.5
  }, chartBefore, { timeout: 6000 })
  await page.waitForTimeout(120)
  const exclusive = await cardSnapshot(SN)
  const chartAfter = await chartMetrics()
  check('card-maximize-exclusive', exclusive.cards.map((c) => c.key).join() === neuronOrder.join()
    && exclusive.cards.filter((c) => c.maximized).length === 1
    && exclusive.cards[0].key === 'activation' && exclusive.cards[0].maximized
    && near(exclusive.cards[0].rect.w, exclusive.grid.w, 1.5) && near(exclusive.cards[0].rect.h, exclusive.cards[0].rect.w, 1.5)
    && exclusive.cards.slice(1).every((c) => !c.maximized && near(c.rect.w, neuronBox[c.key].w, 1.5) && near(c.rect.h, neuronBox[c.key].h, 1.5)
      && c.button.label === '最大化' && c.button.pressed === 'false')
    && exclusive.cards.find((c) => c.key === 'input-space')?.button.label === '最大化',
    exclusive.cards.map((c) => ({ key: c.key, max: c.maximized, rect: c.rect, button: c.button })))
  // 最大化时激活函数图表按新尺寸重排，但仍是同一个图表实例；还原后尺寸回到原样。
  check('card-maximize-chart-reuses-instance', chartAfter.id === chartBefore.id
    && chartAfter.w > chartBefore.w * 1.5 && chartAfter.h > chartBefore.h * 1.5
    && chartAfter.svgW > chartBefore.svgW * 1.5 && chartAfter.svgH > chartBefore.svgH * 1.5,
    { before: chartBefore, after: chartAfter })
  await neuronMaxButton('activation').click()
  await waitRestored(SN, neuronOrder)
  await page.waitForFunction(({ w, h, svgW, svgH }) => {
    const el = document.querySelector('#step-neuron-andor [data-chart-instance]')
    const r = el?.getBoundingClientRect()
    const svg = el?.querySelector('svg')?.getBoundingClientRect()
    return !!r && !!svg
      && Math.abs(r.width - w) < 2 && Math.abs(r.height - h) < 2
      && Math.abs(svg.width - svgW) < 2 && Math.abs(svg.height - svgH) < 2
  }, chartBefore)
  await page.waitForTimeout(80)
  const afterAll = await cardSnapshot(SN)
  const chartBack = await chartMetrics()
  check('card-maximize-restore-after-exclusive', afterAll.cards.map((c) => c.key).join() === neuronOrder.join()
    && afterAll.cards.every((c) => !c.maximized && near(c.rect.w, neuronBox[c.key].w, 1.5) && near(c.rect.h, neuronBox[c.key].h, 1.5)
      && near(c.rect.l, neuronBox[c.key].l, 1.5) && near(c.docT, neuronBox[c.key].docT, 1.5)
      && c.button.label === '最大化' && c.button.pressed === 'false')
    && chartBack.id === chartBefore.id && near(chartBack.w, chartBefore.w, 2) && near(chartBack.h, chartBefore.h, 2)
    && near(chartBack.svgW, chartBefore.svgW, 2) && near(chartBack.svgH, chartBefore.svgH, 2),
    { scrollTop: afterAll.scrollTop, cards: afterAll.cards.map((c) => ({ key: c.key, rect: c.rect, docT: c.docT, expectDocT: neuronBox[c.key].docT })), chart: chartBack, chartBefore })
  // 预设切回 AND，后续步骤沿用初始画面。
  await button('载入 AND').click()
  await waitPreset('AND', -1.5)

  // 七个演示步骤的小框卡片结构一致：原生 Card 槽位、统一的头部/主体/底栏内边距与位置，最大化按钮覆盖每一张卡片。
  const cardAudit = await page.evaluate(({ demos, mainSteps }) => {
    const measure = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }
    }
    const steps = Object.keys(demos).map((id) => {
      const step = document.getElementById(id)
      const cards = [...step.querySelectorAll('[data-demo-card]')]
      return {
        id,
        keys: cards.map((c) => c.getAttribute('data-demo-card')),
        count: step.querySelectorAll('[data-card-maximize]').length,
        cards: cards.map((el) => {
          const card = el.querySelector('[data-slot="card"]')
          const button = el.querySelector('[data-card-maximize]')
          return {
            key: el.getAttribute('data-demo-card'),
            rect: measure(el),
            header: measure(el.querySelector('[data-slot="card-header"]')),
            title: measure(el.querySelector('[data-slot="card-title"]')),
            description: measure(el.querySelector('[data-slot="card-description"]')),
            action: measure(el.querySelector('[data-slot="card-action"]')),
            content: measure(el.querySelector('[data-slot="card-content"]')),
            footer: measure(el.querySelector('[data-slot="card-footer"]')),
            cardSize: card?.getAttribute('data-size'),
            cardClass: card?.getAttribute('class') ?? '',
            sectionClass: el.getAttribute('class') ?? '',
            slots: !!card && !!el.querySelector('[data-slot="card-header"]') && !!el.querySelector('[data-slot="card-title"]')
              && !!el.querySelector('[data-slot="card-description"]') && !!el.querySelector('[data-slot="card-action"]') && !!el.querySelector('[data-slot="card-content"]'),
            button: button ? {
              hook: button.getAttribute('data-card-maximize'),
              label: button.getAttribute('aria-label'),
              pressed: button.getAttribute('aria-pressed'),
              variant: button.getAttribute('data-variant'),
              slot: button.getAttribute('data-slot'),
              title: button.getAttribute('title'),
              inAction: !!button.closest('[data-slot="card-action"]'),
              icons: button.querySelectorAll('svg').length,
            } : null,
          }
        }),
      }
    })
    const allButtons = [...document.querySelectorAll('[data-card-maximize]')]
    return {
      steps,
      mainOutside: mainSteps.every((id) => {
        const canvas = document.querySelector(`#${id} canvas`)
        return !!canvas && !canvas.closest('[data-demo-card]')
      }),
      allButtons: allButtons.length,
      allCards: document.querySelectorAll('[data-demo-card]').length,
      looseButtons: allButtons.filter((b) => !b.closest('[data-demo-card]')).length,
    }
  }, { demos: CARD_DEMOS, mainSteps: MAIN_CANVAS_STEPS })
  const layoutIssues = []
  for (const s of cardAudit.steps) {
    const wantKeys = CARD_DEMOS[s.id]
    if (s.keys.join() !== wantKeys.join()) layoutIssues.push(`${s.id}: 卡片顺序 ${s.keys.join()}`)
    if (s.count !== wantKeys.length) layoutIssues.push(`${s.id}: 最大化按钮 ${s.count}`)
    for (const c of s.cards) {
      const expectFooter = CARD_FOOTERS[s.id].includes(c.key)
      const ok = (a, b, tol = 1.2) => a !== null && b !== null && Math.abs(a - b) <= tol
      if (!c.slots) layoutIssues.push(`${s.id}/${c.key}: 缺 Card 槽位`)
      if (c.cardSize !== 'sm') layoutIssues.push(`${s.id}/${c.key}: Card size=${c.cardSize}`)
      if (!c.button || c.button.hook !== c.key || c.button.variant !== 'ghost' || c.button.slot !== 'button'
        || c.button.label !== '最大化' || c.button.pressed !== 'false' || !c.button.inAction || c.button.icons !== 1 || !c.button.title) {
        layoutIssues.push(`${s.id}/${c.key}: 最大化按钮`)
      }
      if (!ok(c.rect.w, c.rect.h, 1.5)) layoutIssues.push(`${s.id}/${c.key}: 非方形 ${c.rect.w}x${c.rect.h}`)
      if (!ok(c.header.l, c.rect.l) || !ok(c.header.t, c.rect.t + 16) || !ok(c.header.r, c.rect.r)) layoutIssues.push(`${s.id}/${c.key}: CardHeader 内边距`)
      if (!ok(c.title.l, c.rect.l + 16) || !ok(c.description.l, c.rect.l + 16)) layoutIssues.push(`${s.id}/${c.key}: 标题/副标题左对齐`)
      if (!ok(c.action.r, c.rect.r - 16) || !ok(c.action.t, c.rect.t + 16)) layoutIssues.push(`${s.id}/${c.key}: CardAction 位置`)
      if (!ok(c.content.l, c.rect.l) || !ok(c.content.r, c.rect.r) || !ok(c.content.t, c.header.b + 16)) layoutIssues.push(`${s.id}/${c.key}: CardContent 内边距/间距`)
      if (expectFooter) {
        if (!c.footer) layoutIssues.push(`${s.id}/${c.key}: 缺 CardFooter`)
        else if (!ok(c.footer.l, c.rect.l) || !ok(c.footer.r, c.rect.r) || !ok(c.footer.t, c.content.b + 16) || !ok(c.footer.b, c.rect.b - 16)
          || c.footer.h < 39.5 || c.footer.h > 50) {
          layoutIssues.push(`${s.id}/${c.key}: CardFooter 位置/高度 ${c.footer.h.toFixed(1)}`)
        }
      } else if (c.footer) {
        layoutIssues.push(`${s.id}/${c.key}: 不应有 CardFooter`)
      }
      if (!c.cardClass.includes('bg-card') || !c.cardClass.includes('rounded-xl') || !c.cardClass.includes('ring-1')
        || !c.cardClass.includes('shadow-xs') || !c.sectionClass.includes('aspect-square')) {
        layoutIssues.push(`${s.id}/${c.key}: Card 表面/方形类`)
      }
    }
  }
  check('demo-cards-native-layout', layoutIssues.length === 0, layoutIssues)
  check('demo-cards-maximize-coverage', cardAudit.allCards === 27 && cardAudit.allButtons === 27 && cardAudit.looseButtons === 0 && cardAudit.mainOutside,
    { allCards: cardAudit.allCards, allButtons: cardAudit.allButtons, looseButtons: cardAudit.looseButtons, mainOutside: cardAudit.mainOutside, counts: cardAudit.steps.map((s) => `${s.id}:${s.count}`) })

  // 演示控制栏统一为原生 size="sm"：图标按钮与文字按钮同高（32px），不再出现 36px 的 icon 按钮。
  // 只统计标了 data-demo-controls 的控制栏；卡片最大化（icon-sm）、三维切换（xs）等不在控制栏内，保持原尺寸。
  const CONTROL_BUTTON_COUNTS = {
    'step-neuron-andor': 3,
    'step-perceptron-rule': 4,
    'step-perceptron-book': 4,
    'step-hidden-repr': 3,
    'step-descent-lms': 3,
    'step-backprop-bp': 11,
    'step-mnist-replay': 12,
  }
  const controlAudit = await page.evaluate((counts) => {
    const out = {}
    for (const id of Object.keys(counts)) {
      const step = document.getElementById(id)
      const bars = [...(step?.querySelectorAll('[data-demo-controls]') ?? [])]
      const buttons = bars.flatMap((bar) => [...bar.querySelectorAll('[data-slot="button"]')])
      out[id] = {
        bars: bars.length,
        buttons: buttons.map((b) => {
          const r = b.getBoundingClientRect()
          const text = b.textContent.trim()
          return {
            text,
            label: b.getAttribute('aria-label') ?? '',
            height: +r.height.toFixed(1),
            width: +r.width.toFixed(1),
            size: b.getAttribute('data-size'),
            slot: b.getAttribute('data-slot'),
            icon: !text && !!(b.querySelector('svg') || b.querySelector('canvas')),
          }
        }),
      }
    }
    return out
  }, CONTROL_BUTTON_COUNTS)
  const controlIssues = []
  for (const [id, expected] of Object.entries(CONTROL_BUTTON_COUNTS)) {
    const { bars, buttons } = controlAudit[id] ?? { bars: 0, buttons: [] }
    if (bars === 0) controlIssues.push(`${id}: 缺 data-demo-controls`)
    if (buttons.length !== expected) controlIssues.push(`${id}: 按钮 ${buttons.length}/${expected}`)
    const wrong = buttons.filter((b) => b.slot !== 'button' || b.size !== 'sm')
    if (wrong.length) controlIssues.push(`${id}: 非 sm ${wrong.map((b) => `${b.text || b.label}:${b.slot}/${b.size}`).join(',')}`)
    const heights = buttons.map((b) => b.height)
    if (!heights.length || heights.some((h) => Math.abs(h - 32) > 1)) controlIssues.push(`${id}: 高度 ${heights.join('/')}（应 32）`)
    else if (Math.max(...heights) - Math.min(...heights) > 1) controlIssues.push(`${id}: 高度不一致 ${heights.join('/')}`)
    if (!buttons.some((b) => b.icon) || !buttons.some((b) => !b.icon)) controlIssues.push(`${id}: 缺图标或文字按钮`)
  }
  check('demo-control-buttons-uniform', controlIssues.length === 0, { issues: controlIssues, audit: controlAudit })

  // ---------- 其余各节：结构、图示与关键行为 ----------
  const era = id => page.locator(`#${id} [data-era]`).first().textContent()
  /** 等某个演示从头播到完成；先等它进入播放状态，避免读到上一次的完成状态。 */
  const playToEnd = async (id, name) => {
    const step = page.locator(`#${id}`)
    await step.getByRole('button', { name }).click()
    await page.waitForFunction((s) => document.querySelector(`#${s} [data-playback-status]`)?.dataset.playbackStatus === 'playing', id, { timeout: 10000 })
    await page.waitForFunction((s) => document.querySelector(`#${s} [data-playback-status]`)?.dataset.playbackStatus === 'complete', id, { timeout: 120000 })
  }

  // Mark I：随步骤移到第 2 节步骤 1（1958）；第 3 节"联想神经元就是隐藏层"保留内部线束照片与对比图。
  const mark1 = await page.evaluate(() => {
    const step = document.querySelector('#step-perceptron-rule')
    const photos = [...step.querySelectorAll('img')].map((img) => {
      const box = img.parentElement.getBoundingClientRect()
      const r = img.getBoundingClientRect()
      return { w: img.naturalWidth, h: img.naturalHeight, inside: r.left >= box.left - 1 && r.right <= box.right + 1 }
    })
    const wiring = document.querySelector('#step-hidden-hidden-layer img')
    // 演示下方的收尾（data-step-outro）也是 typeset-docs，但属于演示之后，不算正文段。
    const docs = [...step.querySelectorAll(':scope > .typeset.typeset-docs')].filter((d) => !d.hasAttribute('data-step-outro'))
    const schematic = step?.querySelector('svg[aria-label="Mark I 感知机原理"]')
    const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    return {
      era: step?.querySelector('[data-era]')?.textContent ?? null,
      photos,
      wiring: wiring ? { w: wiring.naturalWidth, h: wiring.naturalHeight } : null,
      // Mark I 照片图注只保留纯文本署名，不放外链。
      caption: (() => {
        const f = [...(step?.querySelectorAll('figcaption') ?? [])].find((el) => el.textContent.includes('Wikimedia Commons'))
        return f ? { text: f.textContent.replace(/\s+/g, ' ').trim(), links: f.querySelectorAll('a').length } : null
      })(),
      schematic: !!schematic,
      compare: !!document.querySelector('#step-hidden-hidden-layer svg[aria-label="单层网络与带隐藏层的网络对比"]'),
      people: [...step.querySelectorAll('table')].some((t) => t.querySelector('thead')?.textContent.includes('人物') && t.querySelector('tbody')?.textContent.includes('罗森布拉特')),
      layers: [...step.querySelectorAll('table')].some((t) => t.querySelector('thead')?.textContent.includes('层') && t.querySelector('tbody')?.textContent.includes('联想神经元')),
      // 正文用 data-step-figure 占位：照片与原理图插在三层结构之后、学习率与学习规则之前。
      figureBetween: docs.length === 2 && !!schematic
        && follows(docs[0], schematic) && follows(schematic, docs[1])
        && docs[0].textContent.includes('感光板') && docs[1].textContent.includes('学习率'),
      rule: !!step?.textContent.includes('感知机学习规则') && !!step?.textContent.includes('目标') && !!step?.textContent.includes('学习率'),
    }
  })
  check('mark1-figures', mark1.era === '1958' && mark1.photos.length === 2
    && mark1.photos[0].w === 600 && mark1.photos[1].w === 960 && mark1.photos.every((p) => p.inside)
    && mark1.caption && mark1.caption.links === 0
    && mark1.caption.text.includes('美国国家海军博物馆藏，公有领域。')
    && mark1.caption.text.includes('来源：Wikimedia Commons。')
    && !mark1.caption.text.includes('http')
    && mark1.schematic && mark1.compare && mark1.wiring?.w === 1119
    && mark1.people && mark1.layers && mark1.figureBetween && mark1.rule, mark1)

  // 第 2 节两步：步骤 1（1958）默认「与」讲学习，步骤 2（1969）默认「异或」展示失败。
  check('perceptron-step', await era('step-perceptron-book') === '1969'
    && await page.locator('#step-perceptron-book svg[aria-label="异或线性不可分"]').count() === 1, await era('step-perceptron-book'))
  // 异或一步收束到单层感知机的极限，并把问题交给第 3 节（隐藏层、Mark I 的联想神经元）。
  const xorCopy = await page.locator('#step-perceptron-book').evaluate((step) => [...step.querySelectorAll('.typeset.typeset-docs')].map((el) => el.textContent).join(''))
  check('perceptron-xor-leads-to-hidden', xorCopy.includes('《Perceptrons》') && xorCopy.includes('异或') && xorCopy.includes('隐藏层')
    && xorCopy.includes('联想神经元') && xorCopy.includes('Mark I'), xorCopy)

  // 第一步的演示区域下方用一句引语收尾（Step.outro），引出第二步的异或：
  // 引语在演示之后、正文（演示之前）与演示内部都不再出现；第二步开头也不重复。
  const pOutro = await page.evaluate(() => {
    const step = document.querySelector('#step-perceptron-rule')
    const outro = step?.querySelector('[data-step-outro]')
    const follows = (a, b) => !!(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    const demoEls = [...(step?.querySelectorAll('[data-demo-controls], [data-demo-cards], [data-code-block], [data-playback-status]') ?? [])]
    const docs = [...(step?.querySelectorAll(':scope > .typeset.typeset-docs') ?? [])].filter((d) => !d.hasAttribute('data-step-outro'))
    return {
      count: document.querySelectorAll('[data-step-outro]').length,
      text: (outro?.textContent ?? '').replace(/\s+/g, '').trim(),
      afterDemo: demoEls.length > 0 && demoEls.every((el) => follows(el, outro)),
      aboveProse: docs.some((d) => d.textContent.includes('能学会异或')),
      insideDemo: [...(step?.querySelectorAll('[data-demo-controls], [data-demo-cards], [data-code-block], [data-playback-status]') ?? [])].some((el) => el.textContent.includes('能学会异或')),
      bookStep: (document.querySelector('#step-perceptron-book')?.textContent ?? '').includes('能学会异或'),
    }
  })
  check('perceptron-outro-below-demo', pOutro.count === 1
    && pOutro.text === '这条学习规则能学会异或吗？1969年，这个问题有了否定的答案。'
    && pOutro.afterDemo && !pOutro.aboveProse && !pOutro.insideDemo && !pOutro.bookStep, pOutro)

  await jump('step-perceptron-rule')
  await page.waitForFunction(() => document.querySelector('[data-breadcrumb-step]')?.textContent.trim() === '感知机与 Mark I')
  const pRuleHeader = await headerState()
  check('perceptron-mark1-header', pRuleHeader.chapter === '感知机：从会算到会学' && pRuleHeader.chapterHref === '#chapter-perceptron'
    && pRuleHeader.chapterVisible && pRuleHeader.step === '感知机与 Mark I' && pRuleHeader.current === 'page'
    && pRuleHeader.progress === '第 2 / 7 节 · 步骤 1 / 2', pRuleHeader)
  const pRule = page.locator('#step-perceptron-rule')
  /** 某个感知机演示步骤的派生状态：目标列、输出、真值表对错、输入空间红圈、说明文字、预设与控件。 */
  const perceptronStateOf = (id = 'step-perceptron-rule') => page.locator(`#${id}`).evaluate((step) => {
    const rows = [...step.querySelectorAll('table.truth tbody tr')]
    const group = step.querySelector('[data-slot="button-group"]')
    const resetButton = [...step.querySelectorAll('button')].find((b) => b.textContent.trim() === '重置')
    const playButton = step.querySelector('button[aria-label="播放前向计算动画"]')
    return {
      target: rows.map((row) => row.cells[5].textContent.trim()).join(''),
      out: rows.map((row) => row.cells[4].textContent.trim()).join(''),
      mismatchRows: rows.filter((row) => row.getAttribute('data-mismatch') === 'true').length,
      allOk: rows.length === 4 && rows.every((row) => row.cells[0].textContent.trim() === '与目标相符' && row.getAttribute('data-mismatch') !== 'true'),
      mismatchDots: step.querySelectorAll('svg[aria-label="输入空间与分界直线"] [data-mismatch="true"]').length,
      note: step.querySelector('[data-note-tone]')?.textContent.trim() ?? null,
      presets: [...step.querySelectorAll('button[data-preset]')].map((b) => ({
        name: b.getAttribute('data-preset'), variant: b.getAttribute('data-variant'), pressed: b.getAttribute('aria-pressed'),
      })),
      groupButtons: group ? [...group.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
      playInGroup: !!playButton?.closest('[data-slot="button-group"]'),
      play: playButton ? { variant: playButton.getAttribute('data-variant'), pressed: playButton.getAttribute('aria-pressed') } : null,
      reset: resetButton ? { variant: resetButton.getAttribute('data-variant'), inGroup: !!resetButton.closest('[data-slot="button-group"]') } : null,
    }
  })
  const mismatched = (id = 'step-perceptron-rule') => page.locator(`#${id} table.truth tbody tr[data-mismatch="true"]`).count()
  /** 感知机演示的顶部控件：预设成组；播放与重置独立在组外；选中态用原生 default，未选中/普通按钮用 outline。 */
  const toolbarOk = (s) => s.groupButtons.join() === '载入 与,载入 异或' && !s.playInGroup
    && s.play?.variant === 'outline' && s.play?.pressed === null
    && s.reset?.variant === 'outline' && s.reset.inGroup === false
  // 步骤 1 打开时默认载入「与」：初始权重下一行与目标不符（学习起点），播放 6 步后四行全部相符。
  await page.waitForFunction(() => document.querySelector('#step-perceptron-rule button[data-preset="AND"]')?.getAttribute('aria-pressed') === 'true'
    && document.querySelector('#step-perceptron-rule [data-note-tone]')?.textContent.includes('四行中 1 行'))
  const pAnd0 = await perceptronStateOf('step-perceptron-rule')
  check('perceptron-and-default', pAnd0.target === '0001' && pAnd0.out === '0101' && pAnd0.mismatchRows === 1 && pAnd0.mismatchDots === 1
    && pAnd0.allOk === false
    && pAnd0.note === '当前权重：四行中 1 行与目标不符'
    && pAnd0.presets.find((p) => p.name === 'AND')?.variant === 'default' && pAnd0.presets.find((p) => p.name === 'AND')?.pressed === 'true'
    && pAnd0.presets.find((p) => p.name === 'XOR')?.variant === 'outline' && pAnd0.presets.find((p) => p.name === 'XOR')?.pressed === 'false'
    && toolbarOk(pAnd0), pAnd0)

  await pRule.getByRole('button', { name: '载入 异或' }).click()
  await page.waitForFunction(() => document.querySelector('#step-perceptron-rule button[data-preset="XOR"]')?.getAttribute('aria-pressed') === 'true')
  check('xor-not-learnable', await mismatched() >= 1, await mismatched())
  const pXor = await perceptronStateOf('step-perceptron-rule')
  // 载入异或：目标列、输入空间红圈与真值表对错一起切到异或（初始权重下两行不符）。
  check('perceptron-xor-synced', pXor.target === '0110' && pXor.out === '0101' && pXor.mismatchRows === 2 && pXor.mismatchDots === 2, pXor)
  // 预设成组；播放与重置独立在组外，保持「预设 → 播放 → 重置」的原顺序；选中态是原生 default，未选中是 outline。
  check('perceptron-toolbar', toolbarOk(pXor)
    && pXor.presets.find((p) => p.name === 'XOR')?.variant === 'default' && pXor.presets.find((p) => p.name === 'XOR')?.pressed === 'true'
    && pXor.presets.find((p) => p.name === 'AND')?.variant === 'outline' && pXor.presets.find((p) => p.name === 'AND')?.pressed === 'false', pXor)
  await pRule.getByRole('button', { name: '载入 与' }).click()
  await page.waitForFunction(() => document.querySelector('#step-perceptron-rule button[data-preset="AND"]')?.getAttribute('aria-pressed') === 'true')
  const pAnd = await perceptronStateOf('step-perceptron-rule')
  check('perceptron-and-preset-synced', pAnd.target === '0001' && pAnd.out === '0101' && pAnd.mismatchRows === 1 && pAnd.mismatchDots === 1
    && pAnd.presets.find((p) => p.name === 'AND')?.variant === 'default' && pAnd.presets.find((p) => p.name === 'XOR')?.variant === 'outline', pAnd)
  await playToEnd('step-perceptron-rule', '播放前向计算动画')
  await page.waitForFunction(() => document.querySelector('#step-perceptron-rule [data-note-tone]')?.textContent.includes('四行全部与目标相符'))
  const pAfter = await perceptronStateOf('step-perceptron-rule')
  // 播放后四行全 ✓：输出与目标一致、无不符合行/红圈，说明文字报告收敛步数。
  check('and-learnable', await mismatched() === 0 && pAfter.mismatchDots === 0 && pAfter.target === '0001' && pAfter.out === '0001'
    && pAfter.mismatchRows === 0 && pAfter.allOk && pAfter.note === '第 6 步后，四行全部与目标相符', { mismatched: await mismatched(), pAfter })

  // 步骤 2 打开时默认载入「异或」：真值表两行 ✗、输入空间两个红圈，单层感知机无法把四行全部判对。
  await jump('step-perceptron-book')
  await page.waitForFunction(() => document.querySelector('[data-breadcrumb-step]')?.textContent.trim() === '异或')
  const pBookHeader = await headerState()
  check('perceptron-xor-header', pBookHeader.chapter === '感知机：从会算到会学' && pBookHeader.chapterHref === '#chapter-perceptron'
    && pBookHeader.chapterVisible && pBookHeader.step === '异或' && pBookHeader.current === 'page'
    && pBookHeader.progress === '第 2 / 7 节 · 步骤 2 / 2', pBookHeader)
  await page.waitForFunction(() => document.querySelector('#step-perceptron-book button[data-preset="XOR"]')?.getAttribute('aria-pressed') === 'true'
    && document.querySelector('#step-perceptron-book [data-note-tone]')?.textContent.includes('四行中 2 行'))
  const pBook = await perceptronStateOf('step-perceptron-book')
  check('perceptron-xor-default', pBook.target === '0110' && pBook.out === '0101' && pBook.mismatchRows === 2 && pBook.mismatchDots === 2
    && pBook.allOk === false
    && pBook.note === '当前权重：四行中 2 行与目标不符'
    && pBook.presets.find((p) => p.name === 'XOR')?.variant === 'default' && pBook.presets.find((p) => p.name === 'XOR')?.pressed === 'true'
    && pBook.presets.find((p) => p.name === 'AND')?.variant === 'outline' && pBook.presets.find((p) => p.name === 'AND')?.pressed === 'false'
    && toolbarOk(pBook), pBook)

  // 隐藏表示：载入异或后四行输出与目标一致，隐藏表示图把四个点画出来。
  await jump('step-hidden-repr')
  await page.waitForFunction(() => document.querySelector('[data-breadcrumb-step]')?.textContent.trim() === '隐藏表示')
  const hHeader = await headerState()
  check('hidden-repr-header', hHeader.chapter === '隐藏层' && hHeader.chapterHref === '#chapter-hidden'
    && hHeader.chapterVisible && hHeader.step === '隐藏表示' && hHeader.current === 'page'
    && hHeader.progress === '第 3 / 7 节 · 步骤 3 / 3', hHeader)
  const hRepr = page.locator('#step-hidden-repr')
  /** 隐藏表示演示的派生状态：目标列、对错行数、两张图里的目标点/红圈/虚线圈、权重组、预设选中态与分组。 */
  const hiddenState = () => hRepr.evaluate((step) => {
    const rows = [...step.querySelectorAll('table tbody tr')]
    const canvas = step.querySelector('canvas')
    const w = canvas.__net.readWeights()
    const group = step.querySelector('[data-slot="button-group"]')
    const INPUT = 'svg[aria-label^="输入空间与"]'
    const HIDDEN = 'svg[aria-label="隐藏表示与输出神经元的分界直线"]'
    const plotDots = (sel) => {
      const svg = step.querySelector(sel)
      if (!svg) return []
      return [...svg.querySelectorAll('circle[data-target]')].map((el) => {
        const index = el.getAttribute('data-point-index')
        const ring = svg.querySelector(`[data-mismatch="true"][data-point-index="${index}"]`)
        return {
          index: Number(index),
          target: Number(el.getAttribute('data-target')),
          out: Number(el.getAttribute('data-out')),
          fill: getComputedStyle(el).fill,
          stroke: getComputedStyle(el).stroke,
          mismatch: !!ring,
          mismatchStroke: ring ? getComputedStyle(ring).stroke : null,
        }
      })
    }
    const plotCurrents = (sel) => {
      const svg = step.querySelector(sel)
      return svg ? [...svg.querySelectorAll('[data-current="true"]')].map((el) => ({ index: Number(el.getAttribute('data-point-index')), stroke: getComputedStyle(el).stroke })) : []
    }
    // 隐藏表示图里每个点旁边的输入坐标标签 (x1,x2)：文字色必须是可读的 --muted-foreground，而不是表面色 --muted。
    const hiddenLabels = [...(step.querySelector(HIDDEN)?.querySelectorAll('text') ?? [])]
      .filter((el) => /^\(\d,\d\)$/.test(el.textContent.trim()))
      .map((el) => ({ text: el.textContent.trim(), fill: getComputedStyle(el).fill }))
    return {
      target: rows.map((row) => row.cells[7].textContent.trim()).join(''),
      mismatchRows: rows.filter((row) => row.getAttribute('data-mismatch') === 'true').length,
      mismatchDots: step.querySelectorAll('svg [data-mismatch="true"]').length,
      dots: { input: plotDots(INPUT), hidden: plotDots(HIDDEN) },
      currents: { input: plotCurrents(INPUT), hidden: plotCurrents(HIDDEN) },
      hiddenLabels,
      weights: { W: w.W.map((row) => [...row]), b: w.b.map((row) => [...row]) },
      presets: [...step.querySelectorAll('button[data-preset]')].map((b) => ({
        name: b.getAttribute('data-preset'), variant: b.getAttribute('data-variant'), pressed: b.getAttribute('aria-pressed'),
      })),
      groupButtons: group ? [...group.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
      playInGroup: !!step.querySelector('button[aria-label="播放前向计算动画"]')?.closest('[data-slot="button-group"]'),
    }
  })
  // 第 3 节一启动隐藏表示演示就处于「异或」预设：四行输出与目标一致，输入空间没有红圈（隐藏表示图只画分界，不加红圈）。
  await page.waitForFunction(() => document.querySelector('#step-hidden-repr button[data-preset="xor"]')?.getAttribute('aria-pressed') === 'true')
  const hDefault = await hiddenState()
  check('hidden-default-xor', hDefault.target === '0110' && hDefault.mismatchRows === 0 && hDefault.mismatchDots === 0
    && hDefault.weights.W[0].join() === '1,1,1,1' && hDefault.weights.W[1].join() === '1,-1'
    && hDefault.weights.b[0].join() === '-0.5,-1.5' && hDefault.weights.b[1].join() === '-0.5'
    && hDefault.presets.find((p) => p.name === 'xor')?.variant === 'default' && hDefault.presets.find((p) => p.name === 'xor')?.pressed === 'true', hDefault)
  await hRepr.getByRole('button', { name: '载入异或' }).click()
  await page.waitForFunction(() => document.querySelector('#step-hidden-repr button[data-preset="xor"]')?.getAttribute('aria-pressed') === 'true')
  const hRows = await hRepr.locator('table tbody tr').evaluateAll(rows => rows.map(r => [...r.cells].map(c => c.textContent.trim())))
  // 表头：对错、a_{i=1}、a_{i=2}、a_{j=1}、a_{j=2}、in_k、a_k、目标；输出按 0.5 判定是否为 1。
  check('hidden-xor-solved', hRows.length === 4 && hRows.every(r => (Number(r[6]) >= 0.5 ? 1 : 0) === Number(r[7])), hRows)
  check('hidden-space-plot', await hRepr.locator('svg[aria-label="隐藏表示与输出神经元的分界直线"] circle').count() >= 4)
  // 表头带上"层字母 = 序号"之后更宽：七列都要放得下，不出横向滚动条。
  const hFit = await hRepr.locator('table').evaluate(t => ({ scroll: t.parentElement.scrollWidth, client: t.parentElement.clientWidth }))
  check('hidden-truth-table-fits', hFit.scroll <= hFit.client, hFit)
  const hXor = await hiddenState()
  // 载入异或：画布权重、目标列、真值表与两张图同步；预设成组、播放独立、选中态用原生 default。
  check('hidden-xor-synced', hXor.target === '0110' && hXor.mismatchRows === 0 && hXor.mismatchDots === 0
    && hXor.weights.W[0].join() === '1,1,1,1' && hXor.weights.W[1].join() === '1,-1'
    && hXor.weights.b[0].join() === '-0.5,-1.5' && hXor.weights.b[1].join() === '-0.5', hXor)
  // 两张图的点都按目标值 0110 编码：目标 1 实心、目标 0 空心；当前样本 (1,0) 在两张图里都是虚线圈。
  check('hidden-space-target-encoding', hXor.dots.input.map((d) => d.target).join('') === '0110'
    && hXor.dots.hidden.map((d) => d.target).join('') === '0110'
    && [...hXor.dots.input, ...hXor.dots.hidden].every((d) => d.stroke === palette['--target'].stroke && !d.mismatch)
    && hXor.dots.hidden.filter((d) => d.target === 1).every((d) => d.fill === palette['--target'].fill)
    && hXor.dots.hidden.filter((d) => d.target === 0).every((d) => d.fill === palette['--panel'].fill)
    && hXor.currents.input.length === 1 && hXor.currents.input[0].index === 2
    && hXor.currents.hidden.length === 1 && hXor.currents.hidden[0].index === 2, {
      input: hXor.dots.input, hidden: hXor.dots.hidden, currents: hXor.currents,
    })
  // 隐藏表示图的坐标标签用文字色 --muted-foreground（不是近黑的表面色 --muted）；四个标签都在。
  check('hidden-space-labels-readable', hXor.hiddenLabels.length === 4
    && hXor.hiddenLabels.map((l) => l.text).sort().join() === '(0,0),(0,1),(1,0),(1,1)'
    && hXor.hiddenLabels.every((l) => l.fill === palette['--muted-foreground'].fill || l.fill === palette['--fg'].fill)
    && hXor.hiddenLabels.every((l) => l.fill !== palette['--muted'].fill && l.fill !== palette['--panel'].fill), hXor.hiddenLabels)
  check('hidden-toolbar', hXor.groupButtons.join() === '载入异或,载入初始' && !hXor.playInGroup
    && hXor.presets.find((p) => p.name === 'xor')?.variant === 'default' && hXor.presets.find((p) => p.name === 'xor')?.pressed === 'true'
    && hXor.presets.find((p) => p.name === 'initial')?.variant === 'outline' && hXor.presets.find((p) => p.name === 'initial')?.pressed === 'false', hXor)
  // 载入初始：目标仍是异或，输出与目标只有 (1,1) 一行不符，两张图/真值表的标记一起出现，选中态切到「载入初始」。
  await hRepr.getByRole('button', { name: '载入初始' }).click()
  await page.waitForFunction(() => document.querySelector('#step-hidden-repr button[data-preset="initial"]')?.getAttribute('aria-pressed') === 'true')
  const hInitial = await hiddenState()
  check('hidden-initial-synced', hInitial.target === '0110' && hInitial.mismatchRows === 1 && hInitial.mismatchDots === 1
    && hInitial.weights.W[1].join() === '1,1' && hInitial.weights.b[1].join() === '-1'
    && hInitial.presets.find((p) => p.name === 'initial')?.variant === 'default' && hInitial.presets.find((p) => p.name === 'initial')?.pressed === 'true'
    && hInitial.presets.find((p) => p.name === 'xor')?.variant === 'outline' && hInitial.presets.find((p) => p.name === 'xor')?.pressed === 'false', hInitial)
  // 载入初始：(1,1) 当前输出 1、目标仍是 0 → 两张图里它都是空心目标色点，输入空间出现红圈；隐藏表示图只画分界，不加红圈。
  check('hidden-target-colors-stay-on-mismatch', hInitial.dots.input.map((d) => d.target).join('') === '0110'
    && hInitial.dots.hidden.map((d) => d.target).join('') === '0110'
    && hInitial.dots.input[3].out === 1 && hInitial.dots.input[3].target === 0
    && hInitial.dots.input[3].fill === palette['--panel'].fill
    && hInitial.dots.input[3].mismatch && hInitial.dots.input[3].mismatchStroke === palette['--destructive'].stroke
    && hInitial.dots.input.filter((d) => d.mismatch).length === 1
    && hInitial.dots.hidden[3].target === 0 && hInitial.dots.hidden[3].out === 1
    && hInitial.dots.hidden[3].fill === palette['--panel'].fill
    && hInitial.dots.hidden.every((d) => !d.mismatch), { input: hInitial.dots.input, hidden: hInitial.dots.hidden })
  // 后面的三维视图等检查沿用异或预设。
  await hRepr.getByRole('button', { name: '载入异或' }).click()
  await page.waitForFunction(() => document.querySelector('#step-hidden-repr button[data-preset="xor"]')?.getAttribute('aria-pressed') === 'true')

  // ---------- 神经元的记号 ----------
  // 三层网络按层分字母：输入 a_i、隐藏 a_j、输出 a_k，下标写"层字母 = 序号"；
  // 单神经元演示、感知机学习规则和梯度下降都用 x₁、x₂、y，目标用 t。
  const notation = await page.evaluate(() => {
    const net = (id, selector = `#${id} canvas`) => {
      const n = document.querySelector(selector).__net
      return {
        inputs: n.inputs.map(x => x.label),
        units: n.units.flat().map(u => u.label),
        fakeInput: n.biasNode?.label ?? null,
        biasKnobs: n.units.flat().filter(u => u.biasKnob).length,
        weightNames: n.opts.weightNames ?? 'from-to',
        inLabel: n.opts.inLabel ?? null,
      }
    }
    // KaTeX 的输出里除了可见的 HTML 排版，还带着 MathML 和源码注释；只读可见的那一份。
    // 上下标之间有零宽空格（U+200B），读文本时一并去掉。
    const text = (id, sel) => [...document.querySelectorAll(`#${id} ${sel}`)].map(el => (el.querySelector('.katex-html') ?? el).textContent.replace(/[\s\u200b]+/g, ''))
    return {
      hidden: net('step-hidden-repr'),
      backprop: net('step-backprop-bp'),
      neuron: net('step-neuron-andor'),
      perceptron: net('step-perceptron-rule'),
      descent: net('step-descent-lms', '#step-descent-lms [data-demo-card="neuron"] canvas'),
      descentReadouts: [...document.querySelectorAll('#step-descent-lms [data-descent-readout]')].map(el => ({
        key: el.getAttribute('data-descent-readout'),
        text: el.textContent.trim(),
      })),
      descentParamsText: document.querySelector('#step-descent-lms [data-demo-card="params"]')?.textContent.replace(/\s+/g, '') ?? '',
      hiddenHeaders: text('step-hidden-repr', 'table thead th'),
      descentHeaders: text('step-descent-lms', 'table.truth thead th'),
      deltaRows: text('step-backprop-bp', 'table tbody th'),
      mnistCaptions: text('step-mnist-replay', 'figcaption'),
      hiddenFigure: [...document.querySelectorAll('#step-hidden-why svg text')].map(el => el.textContent).join('|'),
    }
  })
  check('three-layer-notation', notation.hidden.inputs.join() === 'a_{i=1},a_{i=2}'
    && notation.hidden.units.join() === 'a_{j=1},a_{j=2},a_k'
    && notation.backprop.inputs.join() === 'a_{i=1},a_{i=2}'
    && notation.backprop.units.join() === 'a_{j=1},a_{j=2},a_{k=1},a_{k=2}'
    && notation.hiddenHeaders[0] === '是否与目标相符'
    && notation.hiddenHeaders.slice(1).join() === 'ai=1,ai=2,aj=1,aj=2,ink,ak,目标'
    && notation.deltaRows.join() === 'ak=1,ak=2,aj=1,aj=2'
    // 第 6 节一次前向的顺序：输入 a_i → 第一层权重 W^(1) → 隐藏输出 a_j → 输出 a_k。
    && notation.mnistCaptions.join() === 'ai,W(1),aj,ak', notation)
  check('single-layer-notation-kept', notation.neuron.inputs.join() === 'x₁,x₂' && notation.neuron.units.join() === 'y'
    && notation.perceptron.inputs.join() === 'x₁,x₂' && notation.perceptron.units.join() === 'y'
    && notation.descent.inputs.join() === 'x₁,x₂' && notation.descent.units.join() === 'y'
    && notation.descent.biasKnobs === 0
    && notation.descent.weightNames === 'from' && notation.descent.inLabel === 'in'
    && notation.descentReadouts.map((r) => r.key).join() === 'w1,w2,w0,e,step'
    && notation.descentReadouts.find((r) => r.key === 'w0')?.text === '−1.500（固定）'
    && notation.descentParamsText.includes('固定') && !notation.descentParamsText.includes('更新')
    && notation.descentHeaders[0] === '是否与目标相符'
    && notation.descentHeaders.slice(1).join() === 'x1,x2,in,y,t',
    {
      neuron: notation.neuron,
      perceptron: notation.perceptron,
      descent: notation.descent,
      descentReadouts: notation.descentReadouts,
      descentParamsText: notation.descentParamsText,
      descentHeaders: notation.descentHeaders,
    })
  // 偏置画成每个神经元自带的旋钮，不再有假输入节点（a_{i=0} = 1 或 b）。
  check('bias-as-knob', notation.neuron.fakeInput === null && notation.neuron.biasKnobs === 1
    && notation.perceptron.fakeInput === null && notation.perceptron.biasKnobs === 1
    && notation.hidden.fakeInput === null && notation.hidden.biasKnobs === 3
    && notation.backprop.fakeInput === null && notation.backprop.biasKnobs === 4, notation)
  // 偏置的权重名按层给出发层的字母：隐藏层 w_{i=0,j=…}，输出层 w_{j=0,k=…}。
  check('bias-notation', notation.hiddenFigure.includes('wi=0,j=1') && notation.hiddenFigure.includes('wi=0,j=2')
    && notation.hiddenFigure.includes('wj=0,k') && !notation.hiddenFigure.includes('ai=0')
    && !notation.hiddenFigure.includes('wi=0,k'), notation.hiddenFigure)

  // 平方误差与梯度下降：1847 与 1960 两步；等高线不少于 16 条，播完后损失明显下降。
  const descentEras = [await era('step-descent-loss'), await era('step-descent-lms')]
  check('descent-steps', descentEras[0] === '1847' && descentEras[1] === '1960', descentEras)
  // 图示里的学习率写成希腊字母 η：源码里若写成 '\eta'（无效转义）会丢掉反斜杠，渲染成 eta。
  const descentFigure = await page.locator('#step-descent-loss svg[aria-label="损失曲线上的切线与下降步"]').evaluate(svg => [...svg.querySelectorAll('text')].map(t => t.textContent).join('|'))
  check('descent-figure-eta', descentFigure.includes('η') && !descentFigure.includes('eta') && !descentFigure.includes('\\'), descentFigure)
  // 4.1 新顺序：规则 → 损失曲线段 + 损失图 → sigmoid 引入 + g(z) + sigmoid 图像 → 说明；导数推导移到 4.2。
  const loss41 = await page.evaluate(() => {
    const step = document.querySelector('#step-descent-loss')
    const nodes = [...step.children].filter((el) => el.matches('.typeset.typeset-docs') || el.hasAttribute('data-step-figure'))
    return {
      kinds: nodes.map((el) => (el.hasAttribute('data-step-figure') ? 'figure' : 'text')),
      texts: nodes.map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
      figures: nodes.filter((el) => el.hasAttribute('data-step-figure')).map((el) => ({
        arialabels: [...el.querySelectorAll('svg')].map((s) => s.getAttribute('aria-label') ?? ''),
        text: el.textContent.replace(/\s+/g, ' ').trim(),
      })),
      chain: step.textContent.includes('链式法则'),
      tex: [...step.querySelectorAll('annotation')].map((a) => a.textContent).join('\n'),
      displays: step.querySelectorAll('.katex-display').length,
    }
  })
  check('descent-41-figures', loss41.kinds.join() === 'text,figure,text,figure,text'
    && loss41.figures.length === 2
    && loss41.figures[0].arialabels.join() === '损失曲线上的切线与下降步'
    && loss41.figures[1].arialabels.some((a) => a.startsWith('sigmoid 函数图像'))
    && loss41.figures[1].text.includes('sigmoid 函数：输出在 0 到 1 之间')
    && loss41.texts[0].includes('损失曲线') && loss41.texts[0].includes('切线斜率')
    && loss41.texts[2].includes('改用平滑的 sigmoid 函数')
    && loss41.texts[4].includes('输出在 0 到 1 之间，各处都有斜率')
    && !loss41.chain && !loss41.tex.includes("g'(z)") && loss41.displays === 4,
  loss41)
  await jump('step-descent-lms')
  const dLms = page.locator('#step-descent-lms')
  const lms42 = await page.evaluate(() => {
    const step = document.querySelector('#step-descent-lms')
    return {
      tex: [...step.querySelectorAll('.typeset.typeset-docs annotation')].map((a) => a.textContent).join('\n'),
      displays: [...step.querySelectorAll('.typeset.typeset-docs .katex-display')].map((el) => [...el.querySelectorAll('annotation')].map((a) => a.textContent).join(' ')),
      text: [...step.querySelectorAll('.typeset.typeset-docs')].map((el) => el.textContent).join(' ').replace(/\s+/g, ' '),
    }
  })
  const derivIdx = lms42.displays.findIndex((d) => d.includes("g'(z)"))
  const partialIdx = lms42.displays.findIndex((d) => d.includes('\\frac{\\partial E}{\\partial w_i}'))
  check('descent-42-sigmoid-derivative', lms42.text.includes('链式法则')
    && lms42.tex.includes("g'(z)") && lms42.tex.includes('1-g(z)')
    && derivIdx >= 0 && partialIdx > derivIdx,
  { derivIdx, partialIdx, lms42 })
  const num = (text) => Number(text.replace('−', '-'))
  const dRead = async (key) => num(await dLms.locator(`[data-descent-readout="${key}"]`).textContent())
  const dReadText = async (key) => (await dLms.locator(`[data-descent-readout="${key}"]`).textContent()).trim()
  const dCanvasKnobs = await dLms.locator('[data-demo-card="neuron"] canvas').evaluate((el) => {
    const unit = el.__net.units[0][0]
    return {
      biasKnob: !!unit.biasKnob,
      biasEdge: !!unit.biasEdge,
      knobs: el.__net.edges.length + el.__net.units.flat().filter((u) => u.biasKnob).length,
    }
  })
  const dParamsText = await dLms.locator('[data-demo-card="params"]').evaluate((el) => el.textContent.replace(/\s+/g, ''))
  const initW0Text = await dReadText('w0')
  const initLR = num(await dLms.locator('[data-descent-lr]').textContent())
  const contours = await dLms.locator('[data-descent-plot] path').count()
  const fixedLegend = await dLms.locator('[data-descent-legend]').textContent()
  const fixedValley = await dLms.locator('[data-descent-plot] [data-valley]').count()
  const main2dInit = await dLms.locator('[data-descent-plot]').count()
  const main3dInit = await dLms.locator('[data-loss-surface]').count()
  check('descent-fixed-bias', initW0Text === '−1.500（固定）' && near(initLR, 2, 1e-9)
    && dParamsText.includes('固定') && !dParamsText.includes('更新')
    && !dCanvasKnobs.biasKnob && !dCanvasKnobs.biasEdge && dCanvasKnobs.knobs === 2
    && fixedLegend.includes('偏置固定') && fixedLegend.includes('只更新')
    && fixedValley === 1 && main2dInit === 1 && main3dInit === 0,
    { initW0Text, initLR, dParamsText, dCanvasKnobs, fixedLegend, fixedValley, main2dInit, main3dInit })
  check('descent-contours', contours >= 16, contours)
  // 主图 2D/3D 切换：默认 2D 等高线；右下角「三维」按钮与输入空间同款；切到 3D 后等高线隐藏，
  // 曲面、曲面等高线、轨迹、起点、当前点、谷底出现，图例和操作提示同步切换。
  const dLossSwitch = dLms.locator('[data-loss-3d-switch]')
  const d2dInit = await dLms.evaluate((step) => {
    const plot = step.querySelector('[data-loss-plot]')
    const sw = step.querySelector('[data-loss-3d-switch]')
    const pr = plot?.getBoundingClientRect()
    const sr = sw?.getBoundingClientRect()
    return {
      switchText: sw?.textContent.trim() ?? '',
      pressed: sw?.getAttribute('aria-pressed'),
      inPlot: !!sw?.closest('[data-loss-plot]'),
      inInput: !!sw?.closest('[data-demo-card="input-space"]'),
      hint: !!plot?.querySelector('[data-loss-3d-hint]'),
      inside: !!(pr && sr && sr.left >= pr.left - 1 && sr.top >= pr.top - 1 && sr.right <= pr.right + 1 && sr.bottom <= pr.bottom + 1),
      rightGap: pr && sr ? Math.round(pr.right - sr.right) : null,
      bottomGap: pr && sr ? Math.round(pr.bottom - sr.bottom) : null,
    }
  })
  await dLossSwitch.click()
  await dLms.locator('[data-loss-surface]').waitFor()
  const d3d = await dLms.evaluate((step) => {
    const plot = step.querySelector('[data-loss-plot]')
    const surface = step.querySelector('[data-loss-surface]')
    const legend = step.querySelector('[data-descent-legend]')
    const sw = step.querySelector('[data-loss-3d-switch]')
    const hint = step.querySelector('[data-loss-3d-hint]')
    const inputHint = [...step.querySelectorAll('[data-demo-card="input-space"] p')].find((el) => el.textContent.includes('拖动旋转'))
    const inputSwitch = [...step.querySelectorAll('[data-demo-card="input-space"] button')].find((b) => b.textContent.trim() === '三维')
    const rect = (el) => (el ? el.getBoundingClientRect() : null)
    const overlap = (a, b) => (a && b ? !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top) : false)
    const pr = rect(plot)
    const sr = rect(sw)
    const hr = rect(hint)
    const lr = rect(legend)
    const contourGroups = [...step.querySelectorAll('[data-loss-3d-contours] [data-contour-level]')]
    const contoursEl = step.querySelector('[data-loss-3d-contours]')
    const trailEl = step.querySelector('[data-loss-trail]')
    return {
      main: step.querySelector('[data-descent-main-view]')?.getAttribute('data-descent-main-view') ?? null,
      contours: step.querySelectorAll('[data-descent-plot]').length,
      surface: !!surface,
      patches: surface ? Number(surface.getAttribute('data-patches')) : 0,
      trail: surface ? Number(surface.getAttribute('data-trail-count')) : -1,
      start: !!surface?.querySelector('[data-loss-start]'),
      current: !!surface?.querySelector('[data-loss-current]'),
      valley: !!surface?.querySelector('[data-loss-valley]'),
      trailLine: !!surface?.querySelector('[data-loss-trail] polyline'),
      legend: legend?.getAttribute('data-descent-legend') ?? null,
      legendText: legend?.textContent.replace(/\s+/g, ' ') ?? '',
      contours3d: contourGroups.length,
      contourLevels: contourGroups.map((el) => el.getAttribute('data-contour-level')),
      contourMajor: contourGroups.filter((el) => el.getAttribute('data-contour-major') === 'true').map((el) => el.getAttribute('data-contour-level')),
      contourLines: step.querySelectorAll('[data-loss-3d-contours] polyline').length,
      contoursBeforeTrail: !!(contoursEl && trailEl && (contoursEl.compareDocumentPosition(trailEl) & Node.DOCUMENT_POSITION_FOLLOWING)),
      switchText: sw?.textContent.trim() ?? '',
      switchPressed: sw?.getAttribute('aria-pressed'),
      switchInPlot: !!sw?.closest('[data-loss-plot]'),
      switchInInput: !!sw?.closest('[data-demo-card="input-space"]'),
      switchInside: !!(pr && sr && sr.left >= pr.left - 1 && sr.top >= pr.top - 1 && sr.right <= pr.right + 1 && sr.bottom <= pr.bottom + 1),
      switchRightGap: pr && sr ? Math.round(pr.right - sr.right) : null,
      switchBottomGap: pr && sr ? Math.round(pr.bottom - sr.bottom) : null,
      hintText: hint?.textContent.trim() ?? '',
      hintClass: hint?.className ?? '',
      hintLeftGap: pr && hr ? Math.round(hr.left - pr.left) : null,
      hintBottomGap: pr && hr ? Math.round(pr.bottom - hr.bottom) : null,
      inputHintText: inputHint?.textContent.trim() ?? '',
      inputHintClass: inputHint?.className ?? '',
      inputSwitchText: inputSwitch?.textContent.trim() ?? '',
      inputSwitchInCard: !!inputSwitch?.closest('[data-demo-card="input-space"]'),
      buttons3d: [...step.querySelectorAll('button')].filter((b) => b.textContent.trim() === '三维').length,
      overlapSwitchHint: overlap(sr, hr),
      overlapSwitchLegend: overlap(sr, lr),
      overlapHintLegend: overlap(hr, lr),
      zScale: Number(surface?.getAttribute('data-z-scale')),
      zTop: Number(surface?.getAttribute('data-z-top')),
      zExag: Number(surface?.getAttribute('data-z-exaggeration')),
      zTicks: surface?.getAttribute('data-z-ticks') ?? '',
      aria: surface?.getAttribute('aria-label') ?? '',
    }
  })
  const d3dPressed = await dLossSwitch.getAttribute('aria-pressed')
  check('descent-loss-3d-toggle', d2dInit.switchText === '三维' && d2dInit.pressed === 'false'
    && d2dInit.inPlot && !d2dInit.inInput && !d2dInit.hint && d2dInit.inside
    && d2dInit.rightGap >= 0 && d2dInit.rightGap <= 8 && d2dInit.bottomGap >= 0 && d2dInit.bottomGap <= 8
    && d3d.main === '3d' && d3d.contours === 0 && d3d.surface && d3d.patches > 100
    && d3d.trail === 1 && d3d.start && d3d.current && d3d.valley && d3d.trailLine
    && d3d.legend === '3d' && d3d.legendText.includes('损失曲面') && d3d.legendText.includes('下山轨迹') && d3d.legendText.includes('等高线')
    && d3d.switchText === '三维' && d3dPressed === 'true' && d3d.switchInPlot && !d3d.switchInInput && d3d.switchInside
    && d3d.switchRightGap >= 0 && d3d.switchRightGap <= 8 && d3d.switchBottomGap >= 0 && d3d.switchBottomGap <= 8,
    { d2dInit, d3d, d3dPressed })
  // 操作提示与输入空间三维同款（图内左下角）；此时输入空间默认 2D、没有三维提示，主图右下角按钮不与提示/图例重叠。
  check('descent-loss-3d-controls', d3d.hintText === '拖动旋转 · Ctrl+滚轮缩放 · 双击复位'
    && d3d.inputHintText === ''
    && d3d.hintLeftGap >= 0 && d3d.hintLeftGap <= 8 && d3d.hintBottomGap >= 0 && d3d.hintBottomGap <= 8
    && d3d.buttons3d === 2 && d3d.inputSwitchText === '三维' && d3d.inputSwitchInCard
    && !d3d.overlapSwitchHint && !d3d.overlapSwitchLegend && !d3d.overlapHintLegend,
    { hintText: d3d.hintText, hintClass: d3d.hintClass, inputHintText: d3d.inputHintText, inputHintClass: d3d.inputHintClass, buttons3d: d3d.buttons3d, gaps: [d3d.hintLeftGap, d3d.hintBottomGap], overlaps: [d3d.overlapSwitchHint, d3d.overlapSwitchLegend, d3d.overlapHintLegend] })
  // 曲面上的等高线：与二维图同一套 level 和折线，画在轨迹/标记下面；图例有对应条目。
  check('descent-loss-3d-contours', d3d.contours3d >= 16 && d3d.contourLevels.includes('0.50')
    && ['0.25', '0.50', '0.75', '1.00'].every((lv) => d3d.contourMajor.includes(lv))
    && d3d.contourLines > 0 && d3d.contoursBeforeTrail
    && d3d.legendText.includes('等高线') && d3d.legendText.includes('相邻两条相差 0.05'),
    { contours3d: d3d.contours3d, contourLevels: d3d.contourLevels, contourMajor: d3d.contourMajor, contourLines: d3d.contourLines, contoursBeforeTrail: d3d.contoursBeforeTrail })
  // 纵轴拉伸：E 轴收到 1.1 左右、RZ 放大，纵向夸张约 1.6 倍；刻度、aria 与图例说明一致。
  check('descent-loss-3d-zscale', d3d.zTop >= 1 && d3d.zTop <= 1.2 && d3d.zScale >= 140 && d3d.zExag >= 1.5
    && ['0', '0.5', '1'].every((v) => d3d.zTicks.split(',').includes(v))
    && d3d.aria.includes(`E 轴 0 到 ${d3d.zTop.toFixed(2)}`) && d3d.aria.includes('纵向已放大')
    && d3d.legendText.includes('纵向已放大'),
    { zScale: d3d.zScale, zTop: d3d.zTop, zExag: d3d.zExag, zTicks: d3d.zTicks, aria: d3d.aria })
  // 拖动旋转、双击复位。
  const surfLocator = dLms.locator('[data-loss-surface]')
  await surfLocator.scrollIntoViewIfNeeded()
  const az0 = Number(await surfLocator.getAttribute('data-az'))
  const sbox = await surfLocator.boundingBox()
  await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sbox.x + sbox.width / 2 + 70, sbox.y + sbox.height / 2 - 20, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(120)
  const az1 = Number(await surfLocator.getAttribute('data-az'))
  await surfLocator.dblclick()
  await page.waitForTimeout(120)
  const az2 = Number(await surfLocator.getAttribute('data-az'))
  check('descent-loss-3d-rotate', Math.abs(az1 - az0) > 0.05 && near(az2, -0.62, 0.02), { az0, az1, az2 })
  // 三维状态下一步进：轨迹从 1 个点变 2 个点；当前点/画布按固定偏置的 Δw1、Δw2 更新；切回二维恢复等高线。
  const descentSamples = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 1]]
  const expectedStep = (() => {
    let g1 = 0, g2 = 0
    for (const [x1, x2, t] of descentSamples) {
      const y = bpSigmoid(4.5 * x1 + 3 * x2 - 1.5)
      const d = (t - y) * y * (1 - y)
      g1 += d * x1; g2 += d * x2
    }
    return { w1: 4.5 + initLR * g1, w2: 3 + initLR * g2 }
  })()
  await dLms.getByRole('button', { name: '步进', exact: true }).click()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-descent-lms')
    return step?.querySelector('[data-playback-status]')?.dataset.playbackStatus === 'ready'
      && step?.querySelector('[data-loss-surface]')?.getAttribute('data-trail-count') === '2'
  }, undefined, { timeout: 10000 })
  const stepCanvas = await dLms.locator('[data-demo-card="neuron"] canvas').evaluate((el) => {
    const w = el.__net.readWeights()
    return { W: [...w.W[0]], b: [...w.b[0]] }
  })
  const stepReads = { w0: await dReadText('w0'), w1: await dRead('w1'), w2: await dRead('w2') }
  const step3d = await dLms.evaluate((step) => {
    const surface = step.querySelector('[data-loss-surface]')
    return {
      trail: Number(surface?.getAttribute('data-trail-count')),
      w1: Number(surface?.getAttribute('data-current-w1')),
      w2: Number(surface?.getAttribute('data-current-w2')),
      patches: Number(surface?.getAttribute('data-patches')),
      contour: step.querySelectorAll('[data-descent-plot]').length,
    }
  })
  await dLossSwitch.click()
  await dLms.locator('[data-descent-plot]').waitFor()
  const back2d = await dLms.evaluate((step) => ({
    main: step.querySelector('[data-descent-main-view]')?.getAttribute('data-descent-main-view') ?? null,
    contour: step.querySelectorAll('[data-descent-plot]').length,
    surface: step.querySelectorAll('[data-loss-surface]').length,
    trail: Number(step.querySelector('[data-descent-plot]')?.getAttribute('data-trail') ?? -1),
    legend: step.querySelector('[data-descent-legend]')?.getAttribute('data-descent-legend') ?? null,
  }))
  const backPressed = await dLossSwitch.getAttribute('aria-pressed')
  const backSwitchText = (await dLossSwitch.textContent()).trim()
  check('descent-loss-3d-follows-training', near(stepCanvas.b[0], -1.5, 1e-12)
    && near(stepCanvas.W[0], expectedStep.w1, 1e-8) && near(stepCanvas.W[1], expectedStep.w2, 1e-8)
    && near(stepReads.w1, expectedStep.w1, 5e-4) && near(stepReads.w2, expectedStep.w2, 5e-4)
    && stepReads.w0 === '−1.500（固定）'
    && step3d.trail === 2 && near(step3d.w1, expectedStep.w1, 5e-4) && near(step3d.w2, expectedStep.w2, 5e-4)
    && step3d.patches > 100 && step3d.contour === 0
    && back2d.main === '2d' && back2d.contour === 1 && back2d.surface === 0 && back2d.trail === 2 && back2d.legend === '2d' && backPressed === 'false' && backSwitchText === '三维',
    { expectedStep, stepCanvas, stepReads, step3d, back2d, backPressed, backSwitchText })
  await playToEnd('step-descent-lms', '播放前向计算动画')
  const lossE = Number(await dLms.locator('[data-descent-readout="e"]').textContent())
  check('descent-converges', Number.isFinite(lossE) && lossE < 0.3, lossE)
  // 播放/暂停是切换态：停下时回到 outline；步进与重置留在同一组，播放按钮独立在组外。
  const dToolbar = await dLms.evaluate((step) => {
    const play = step.querySelector('button[aria-label="播放前向计算动画"]')
    const buttons = [...step.querySelectorAll('[data-slot="button-group"] button')]
    return {
      play: play ? { variant: play.getAttribute('data-variant'), pressed: play.getAttribute('aria-pressed'), inGroup: !!play.closest('[data-slot="button-group"]') } : null,
      groupButtons: buttons.map((b) => b.textContent.trim()),
      groupVariants: buttons.map((b) => b.getAttribute('data-variant')),
    }
  })
  check('descent-toolbar', dToolbar.play?.variant === 'outline' && dToolbar.play.pressed === 'false' && !dToolbar.play.inGroup
    && dToolbar.groupButtons.join() === '步进,重置' && dToolbar.groupVariants.every((v) => v === 'outline'), dToolbar)
  // 这一步给出 LMS 的公式和一段静态代码：代码不按行播放，所以不挂单步控制条。
  const descentDisplays = await dLms.locator('.typeset.typeset-docs .katex-display').count()
  const descentCodeLines = await dLms.locator('[data-code-block="descent"] [data-line]').count()
  const descentAutoBar = await dLms.getByRole('button', { name: '自动执行' }).count()
  // 静态代码：官方 Code Block（文件头、复制按钮、行号、shiki 高亮），不标当前行、不加单步控制条。
  const descentCodeBlock = await dLms.locator('[data-code-block="descent"]').evaluate((block) => {
    const pre = block.querySelector('[data-slot="code-block-content"]')
    const lines = [...block.querySelectorAll('[data-slot="code-block-line"]')]
    return {
      title: block.querySelector('[data-slot="code-block-title"]')?.textContent.trim() ?? null,
      lines: lines.length,
      marked: lines.filter((el) => el.hasAttribute('data-highlighted')).length,
      highlighted: lines.filter((el) => el.getAttribute('data-variant') === 'highlighted').length,
      numbered: pre?.hasAttribute('data-numbered') ?? false,
      counterReset: pre?.style.counterReset ?? null,
      copy: block.querySelector('[data-slot="code-block-copy-button"]')?.getAttribute('aria-label') ?? null,
      footer: block.querySelector('[data-slot="code-block-footer"]')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    }
  })
  check('descent-formulas-and-code', descentDisplays >= 1 && descentCodeLines === 9 && descentAutoBar === 0
    && descentCodeBlock.title === 'train_step（一步梯度下降）' && descentCodeBlock.lines === 9
    && descentCodeBlock.marked === 0 && descentCodeBlock.highlighted === 0
    && descentCodeBlock.numbered && descentCodeBlock.counterReset === 'line 0'
    && descentCodeBlock.copy === 'Copy' && descentCodeBlock.footer.includes('展示代码 · 浏览器不执行 Python'),
  { descentDisplays, descentCodeLines, descentAutoBar, descentCodeBlock })
  // 真值表：训练到损失降下来之后，四种输入组合全部与目标相符。
  const descentRows = await dLms.locator('table.truth tbody tr').count()
  const descentMismatch = await dLms.locator('table.truth tbody tr[data-mismatch="true"]').count()
  check('descent-truth-table', descentRows === 4 && descentMismatch === 0, { descentRows, descentMismatch })
  // 神经元卡片跟着训练走：画布上的 w1、w2 等于参数读数，偏置固定 −1.5。
  const descentNet = await dLms.locator('canvas:not([data-surface3d])').first().evaluate((el) => {
    const w = el.__net.readWeights()
    return { W: [...w.W[0]], b: [...w.b[0]] }
  })
  const readW0Text = await dReadText('w0')
  const readW1 = num(await dLms.locator('[data-descent-readout="w1"]').textContent())
  const readW2 = num(await dLms.locator('[data-descent-readout="w2"]').textContent())
  check('descent-network-follows-training',
    // 参数读数保留三位小数，这里按这个精度比较。
    near(descentNet.W[0], readW1, 5e-4) && near(descentNet.W[1], readW2, 5e-4)
    && near(descentNet.b[0], -1.5, 1e-12) && readW0Text === '−1.500（固定）',
    { descentNet, readW0Text, readW1, readW2 })

  // ---------- 五张卡片的多卡片网格：最大化 / 还原 ----------
  const SD = 'step-descent-lms'
  const descentOrder = CARD_DEMOS[SD]
  const descentBefore = await cardSnapshot(SD)
  // 同 neuron：纵向位置按内容坐标（docT）比较，避免点按钮带来的正文滚动影响还原断言。
  const descentBox = Object.fromEntries(descentBefore.cards.map((c) => [c.key, { ...c.rect, docT: c.docT }]))
  // 神经元卡片里的 KnobNet 画布：按卡片主体高度等比适配，完整落在主体内（不被裁切），保持 300:216 比例。
const dNeuronFit = await page.evaluate(() => {
  const card = document.querySelector('#step-descent-lms [data-demo-card="neuron"]')
  const cv = card?.querySelector('canvas')
  const content = card?.querySelector('[data-slot="card-content"]')
  if (!cv || !content) return null
  const c = cv.getBoundingClientRect(), k = content.getBoundingClientRect()
  return {
    canvas: { l: +c.left.toFixed(1), r: +c.right.toFixed(1), t: +c.top.toFixed(1), b: +c.bottom.toFixed(1), w: +c.width.toFixed(1), h: +c.height.toFixed(1) },
    content: { l: +k.left.toFixed(1), r: +k.right.toFixed(1), t: +k.top.toFixed(1), b: +k.bottom.toFixed(1), h: +k.height.toFixed(1) },
  }
})
check('descent-neuron-canvas-fits', !!dNeuronFit && dNeuronFit.canvas.w > 40 && dNeuronFit.canvas.h > 40
  && Math.abs(dNeuronFit.canvas.w / dNeuronFit.canvas.h - 300 / 216) < 0.03
  && dNeuronFit.canvas.t >= dNeuronFit.content.t - 1 && dNeuronFit.canvas.b <= dNeuronFit.content.b + 1
  && dNeuronFit.canvas.l >= dNeuronFit.content.l - 1 && dNeuronFit.canvas.r <= dNeuronFit.content.r + 1, dNeuronFit)
// 交互提示写在画布上方：网络画布不再带原生 title（悬停浮层会盖住网络图），aria-label 保留。
const canvasHints = await page.evaluate(() => {
  const canvases = ['#step-hidden-repr canvas', '#step-backprop-bp canvas', '#step-descent-lms [data-demo-card="neuron"] canvas'].map((sel) => {
    const c = document.querySelector(sel)
    return c ? { sel, title: c.getAttribute('title'), aria: c.getAttribute('aria-label') || '' } : null
  })
  const text = (sel) => document.querySelector(sel)?.textContent ?? ''
  return { canvases, hidden: text('#step-hidden-repr'), backprop: text('#step-backprop-bp'), descent: text('#step-descent-lms') }
})
check('canvas-hints-inline', canvasHints.canvases.every((c) => c && c.title === null && c.aria.length > 0)
  && canvasHints.hidden.includes('点击神经元可查看它的激活函数')
  && canvasHints.backprop.includes('点击神经元查看它的激活函数')
  && canvasHints.descent.includes('点击输入开关可切换 0 / 1'), canvasHints.canvases)
// 网络画布里的旋钮（连线旋钮与偏置旋钮）圆、以及悬停时放大后的旋钮和它上方的取值框都要完整落在画布内：
// 隐藏表示的顶部偏置旋钮曾被顶边裁掉一截，取值框也被裁过。
const knobFit = await page.evaluate(() => {
  const out = {}
  const targets = [
    ['hidden', '#step-hidden-repr canvas'],
    ['backprop', '#step-backprop-bp canvas'],
    ['neuron', '#step-neuron-andor canvas'],
    ['perceptron', '#step-perceptron-rule canvas'],
    ['descent', '#step-descent-lms [data-demo-card="neuron"] canvas'],
  ]
  for (const [name, sel] of targets) {
    const net = document.querySelector(sel)?.__net
    if (!net || !net.edges) { out[name] = null; continue }
    const knobs = [...net.edges.map((e) => e.knob), ...(net.units ?? []).flat().map((u) => u.biasKnob).filter(Boolean)]
    const r = (k) => k.r ?? 0
    out[name] = {
      W: net.opts.width, H: net.opts.height, n: knobs.length,
      minY: +Math.min(...knobs.map((k) => k.y - r(k))).toFixed(1),
      maxY: +Math.max(...knobs.map((k) => k.y + r(k))).toFixed(1),
      minX: +Math.min(...knobs.map((k) => k.x - r(k))).toFixed(1),
      maxX: +Math.max(...knobs.map((k) => k.x + r(k))).toFixed(1),
      // 悬停时旋钮半径放大到 1.9 倍，并在旋钮上方 28px 处弹出 24px 高的取值框（见 engine/knobnet.ts）。
      minPopupTop: +Math.min(...knobs.map((k) => k.y - 1.9 * r(k) - 28)).toFixed(1),
      maxPopupBottom: +Math.max(...knobs.map((k) => k.y + 1.9 * r(k) + 24)).toFixed(1),
    }
  }
  return out
})
check('knob-layout-within-canvas', ['hidden', 'backprop', 'neuron', 'perceptron', 'descent'].every((k) => knobFit[k] && knobFit[k].n > 0
  && knobFit[k].minY >= 0 && knobFit[k].maxY <= knobFit[k].H && knobFit[k].minX >= 0 && knobFit[k].maxX <= knobFit[k].W
  && knobFit[k].minPopupTop >= 0 && knobFit[k].maxPopupBottom <= knobFit[k].H)
  && knobFit.descent?.n === 2, knobFit)
check('descent-cards-maximize-ready', descentBefore.cards.map((c) => c.key).join() === descentOrder.join()
    && descentBefore.cards.every((c) => c.button && c.button.label === '最大化' && c.button.pressed === 'false'
      && near(c.rect.w, c.rect.h, 1.5) && near(c.rect.w, descentBox[c.key].w, 1.5)),
    descentBefore.cards.map((c) => ({ key: c.key, rect: c.rect, button: c.button })))
  const descentMaxButton = (key) => dLms.locator(`[data-card-maximize="${key}"]`)
  await descentMaxButton('params').click()
  await waitMaximized(SD, 'params')
  await page.waitForTimeout(120)
  const dParams = await cardSnapshot(SD)
  const dParamsMax = dParams.cards.find((c) => c.key === 'params')
  check('descent-card-maximize-grid', dParams.cards.map((c) => c.key).join() === 'params,neuron,loss,input-space,truth-table'
    && dParams.cards.filter((c) => c.maximized).length === 1 && dParamsMax.maximized
    && near(dParamsMax.rect.w, dParams.grid.w, 1.5) && near(dParamsMax.rect.h, dParamsMax.rect.w, 1.5)
    && near(dParamsMax.rect.l, dParams.grid.l, 1.5) && near(dParamsMax.rect.t, dParams.grid.t, 1.5)
    && dParams.cards.filter((c) => c.key !== 'params').every((c) => !c.maximized && near(c.rect.w, c.rect.h, 1.5)
      && near(c.rect.w, descentBox[c.key].w, 1.5) && near(c.rect.h, descentBox[c.key].h, 1.5)
      && c.button.label === '最大化' && c.button.pressed === 'false')
    && dParamsMax.button.label === '还原' && dParamsMax.button.pressed === 'true',
    dParams.cards.map((c) => ({ key: c.key, max: c.maximized, rect: c.rect, button: c.button })))
  // 点另一张的最大化按钮：前一张自动还原；只有当前这一张最大化。
  await descentMaxButton('truth-table').click()
  await waitMaximized(SD, 'truth-table')
  await page.waitForTimeout(120)
  const dTruth = await cardSnapshot(SD)
  const dTruthMax = dTruth.cards.find((c) => c.key === 'truth-table')
  const dParamsBack = dTruth.cards.find((c) => c.key === 'params')
  check('descent-card-maximize-exclusive', dTruth.cards.map((c) => c.key).join() === 'truth-table,neuron,loss,params,input-space'
    && dTruth.cards.filter((c) => c.maximized).length === 1 && dTruthMax.maximized && !dParamsBack.maximized
    && near(dParamsBack.rect.w, descentBox.params.w, 1.5) && near(dParamsBack.rect.h, descentBox.params.h, 1.5)
    && dParamsBack.button.label === '最大化' && dParamsBack.button.pressed === 'false'
    && near(dTruthMax.rect.w, dTruth.grid.w, 1.5) && near(dTruthMax.rect.h, dTruthMax.rect.w, 1.5)
    && dTruth.cards.filter((c) => c.key !== 'truth-table').every((c) => !c.maximized && near(c.rect.w, c.rect.h, 1.5)),
    dTruth.cards.map((c) => ({ key: c.key, max: c.maximized, rect: c.rect, button: c.button })))
  await descentMaxButton('truth-table').click()
  await waitRestored(SD, descentOrder)
  await page.waitForTimeout(120)
  const dRestored = await cardSnapshot(SD)
  check('descent-card-maximize-restore', dRestored.cards.map((c) => c.key).join() === descentOrder.join()
    && dRestored.cards.every((c) => !c.maximized && near(c.rect.w, descentBox[c.key].w, 1.5) && near(c.rect.h, descentBox[c.key].h, 1.5)
      && near(c.rect.l, descentBox[c.key].l, 1.5) && near(c.docT, descentBox[c.key].docT, 1.5)
      && c.button.label === '最大化' && c.button.pressed === 'false'),
    { scrollTop: dRestored.scrollTop, cards: dRestored.cards.map((c) => ({ key: c.key, rect: c.rect, docT: c.docT, expectDocT: descentBox[c.key].docT, button: c.button })) })

  // 第 4 节输入空间默认二维：先核对默认态的 2D 分界线、图例与无 3D/0.5 平面残留，再切到三维做最大化画布测试。
  const descentInputCard = dLms.locator('[data-demo-card="input-space"]')
  const descentInputSwitch = descentInputCard.getByRole('button', { name: '三维', exact: true })
  const descentDefault = await descentInputCard.evaluate((card) => {
    const svg = card.querySelector('svg[aria-label^="输入空间与"]')
    const footer = card.querySelector('[data-slot="card-footer"]')
    // 卡片里还有最大化按钮（ghost），视角开关是文字为「三维」的那颗。
    const toggle = [...card.querySelectorAll('button[aria-pressed]')].find((b) => b.textContent.trim() === '三维')
      ?? card.querySelector('button[aria-pressed]')
    return {
      pressed: toggle?.getAttribute('aria-pressed') ?? null,
      variant: toggle?.getAttribute('data-variant') ?? null,
      svgs: card.querySelectorAll('svg[aria-label^="输入空间与"]').length,
      surfaces: card.querySelectorAll('canvas[data-surface3d], svg[aria-label^="输入空间的三维视图"]').length,
      boundary: svg ? svg.querySelectorAll('line[stroke-width="2"]').length : 0,
      legend: footer?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      swatches: [...(footer?.querySelectorAll('[data-legend-swatch]') ?? [])].map((s) => s.getAttribute('data-legend-swatch')),
      plane: card.querySelectorAll('[data-surface-plane]').length,
    }
  })
  check('descent-defaults-to-2d', descentDefault.pressed === 'false' && descentDefault.variant === 'outline'
    && descentDefault.svgs === 1 && descentDefault.surfaces === 0 && descentDefault.boundary >= 1
    && ['目标 1', '目标 0', '与目标不符'].every((text) => descentDefault.legend.includes(text))
    && !descentDefault.legend.includes('函数值 = 0.5 平面') && !descentDefault.swatches.includes('plane')
    && descentDefault.plane === 0, descentDefault)
  await descentInputSwitch.click()
  await page.waitForFunction(() => {
    const el = document.querySelector('#step-descent-lms canvas[data-surface3d], #step-descent-lms svg[aria-label^="输入空间的三维视图"]')
    return !!el && (el.tagName === 'CANVAS' ? el.width > 0 && el.height > 0 : el.querySelectorAll('polygon').length >= 576)
  }, undefined, { timeout: 6000 })
  // 输入空间卡片里的三维画布：最大化后容器变大，Surface3D 的 ResizeObserver 重新测量并重绘；还原后回到原尺寸。
  const dSurface = dLms.locator('canvas[data-surface3d], svg[aria-label^="输入空间的三维视图"]')
  const surfaceMetrics = () => dSurface.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const canvas = el.tagName === 'CANVAS'
    return {
      canvas,
      bboxW: +r.width.toFixed(1), bboxH: +r.height.toFixed(1),
      bufW: canvas ? el.width : 0, bufH: canvas ? el.height : 0,
    }
  })
  const surfaceBefore = await surfaceMetrics()
  await descentMaxButton('input-space').click()
  await waitMaximized(SD, 'input-space')
  await page.waitForFunction((before) => {
    const el = document.querySelector('#step-descent-lms canvas[data-surface3d], #step-descent-lms svg[aria-label^="输入空间的三维视图"]')
    if (!el) return false
    const r = el.getBoundingClientRect()
    if (r.width <= before.bboxW * 1.5 || r.height <= before.bboxH * 1.5) return false
    return el.tagName !== 'CANVAS' || (el.width > before.bufW * 1.5 && el.height > before.bufH * 1.5)
  }, surfaceBefore, { timeout: 6000 })
  await page.waitForTimeout(120)
  const surfaceAfter = await surfaceMetrics()
  const dSurfaceCard = await cardSnapshot(SD)
  const dSurfaceMax = dSurfaceCard.cards.find((c) => c.key === 'input-space')
  check('descent-card-maximize-surface', dSurfaceCard.cards.map((c) => c.key).join() === 'input-space,neuron,loss,params,truth-table'
    && dSurfaceCard.cards.filter((c) => c.maximized).length === 1 && dSurfaceMax.maximized
    && near(dSurfaceMax.rect.w, dSurfaceCard.grid.w, 1.5) && near(dSurfaceMax.rect.h, dSurfaceMax.rect.w, 1.5)
    && near(surfaceAfter.bboxW, dSurfaceMax.content.r - dSurfaceMax.content.l - 32, 2)
    && surfaceAfter.bboxW > surfaceBefore.bboxW * 1.5 && surfaceAfter.bboxH > surfaceBefore.bboxH * 1.5
    && (!surfaceAfter.canvas || (surfaceAfter.bufW > surfaceBefore.bufW * 1.5 && surfaceAfter.bufH > surfaceBefore.bufH * 1.5)),
    { before: surfaceBefore, after: surfaceAfter, card: dSurfaceMax.rect, grid: dSurfaceCard.grid })
  await descentMaxButton('input-space').click()
  await waitRestored(SD, descentOrder)
  await page.waitForFunction((before) => {
    const el = document.querySelector('#step-descent-lms canvas[data-surface3d], #step-descent-lms svg[aria-label^="输入空间的三维视图"]')
    if (!el) return false
    const r = el.getBoundingClientRect()
    if (Math.abs(r.width - before.bboxW) > 2 || Math.abs(r.height - before.bboxH) > 2) return false
    return el.tagName !== 'CANVAS' || (Math.abs(el.width - before.bufW) <= 2 && Math.abs(el.height - before.bufH) <= 2)
  }, surfaceBefore, { timeout: 6000 })
  await page.waitForTimeout(80)
  const surfaceRestored = await surfaceMetrics()
  const dAfterSurface = await cardSnapshot(SD)
  check('descent-card-maximize-surface-restore', dAfterSurface.cards.map((c) => c.key).join() === descentOrder.join()
    && dAfterSurface.cards.every((c) => !c.maximized && near(c.rect.w, descentBox[c.key].w, 1.5) && near(c.rect.h, descentBox[c.key].h, 1.5)
      && near(c.rect.l, descentBox[c.key].l, 1.5) && near(c.docT, descentBox[c.key].docT, 1.5))
    && near(surfaceRestored.bboxW, surfaceBefore.bboxW, 2) && near(surfaceRestored.bboxH, surfaceBefore.bboxH, 2)
    && (!surfaceRestored.canvas || (near(surfaceRestored.bufW, surfaceBefore.bufW, 2) && near(surfaceRestored.bufH, surfaceBefore.bufH, 2))),
    { scrollTop: dAfterSurface.scrollTop, before: surfaceBefore, restored: surfaceRestored, cards: dAfterSurface.cards.map((c) => ({ key: c.key, rect: c.rect, docT: c.docT, expectDocT: descentBox[c.key].docT })) })

  // ---------- 输入空间卡片的三维视图 ----------
  // 平面视图是默认；右下角的「三维」开关切到以函数值为高度的曲面，再点一次切回。
  // 第 4 节输入空间也已改为默认二维（与第 1/2/3 节一致）；只有第 4 节的 sigmoid 三维视图叠加
  // 函数值 = 0.5 的水平平面（交线对应二维分界线）；第 1/2/3 节是阶跃曲面，三维里不画平面/交线。
  // 桌面最大化画布测试前先切到三维。
  // 浏览器有 WebGL 时用 three.js 渲染（canvas[data-surface3d]），否则回退到静态的 SVG 视图。
  const view3d = id => page.locator(`#${id} canvas[data-surface3d], #${id} svg[aria-label^="输入空间的三维视图"]`)
  const view2d = id => page.locator(`#${id} svg[aria-label^="输入空间与"]`)
  // 第 4 节主图也新增了一个「三维」开关；输入空间的开关一律按卡片区域限定，避免同页两个同名按钮。
  const switch3d = id => page.locator(`#${id} [data-demo-card="input-space"]`).getByRole('button', { name: '三维', exact: true })
  const surfaceInfo = id => view3d(id).evaluate(el => {
    const canvas = el.tagName === 'CANVAS'
    return {
      kind: canvas ? 'canvas' : 'svg',
      ready: canvas ? el.width > 0 && el.height > 0 : el.querySelectorAll('polygon').length >= 576,
      // 画布视图的轴标签是叠在上面的 HTML 元素，SVG 视图里是 <text>。
      labels: (canvas ? [...el.parentElement.querySelectorAll('span')] : [...el.querySelectorAll('text')]).map(n => n.textContent.trim()),
    }
  })
  /** 轴标签在屏幕上的位置：相机转动或缩放后它们会跟着移动。 */
  const labelPositions = id => view3d(id).evaluate(el => [...el.parentElement.querySelectorAll('span')].map(n => n.style.transform))
  /** 三维视图里的样本点：WebGL 读画布上记录的目标值与实际高度；SVG 回退读点的高度与目标值。 */
  const markers3d = (id) => view3d(id).evaluate((el) => {
    if (el.tagName === 'CANVAS') {
      return { kind: 'canvas', targets: el.dataset.markerTargets ?? '', heights: el.dataset.markerHeights ?? '' }
    }
    return {
      kind: 'svg',
      marks: [...el.querySelectorAll('g[data-point-index]')].map((g) => {
        const dot = g.querySelector('circle[data-marker-point]')
        return {
          index: Number(g.getAttribute('data-point-index')),
          a1: Number(g.getAttribute('data-a1')),
          a2: Number(g.getAttribute('data-a2')),
          target: Number(dot?.getAttribute('data-target')),
          cy: Number(dot?.getAttribute('cy')),
          fill: dot ? getComputedStyle(dot).fill : null,
          stroke: dot ? getComputedStyle(dot).stroke : null,
        }
      }),
    }
  })
  /**
   * 三维点的高度 = 目标值：WebGL 核对画布实际使用的 markerHeights；
   * SVG 回退用与画面相同的 project(u, v, z) 核对 cy，目标是 0 或 1。
   */
  const targets3dOk = async (id, expected, lo, hi) => {
    const info = await markers3d(id)
    const want = expected.join(',')
    if (info.kind === 'canvas') return info.targets === want && info.heights === want
    return info.marks.length === expected.length
      && info.marks.every((m, i) => m.index === i && m.target === expected[i]
        && near(m.cy, project((m.a1 - lo) / (hi - lo), (m.a2 - lo) / (hi - lo), m.target).y, 0.02))
  }
  const surfaceSelector = id => `#${id} canvas[data-surface3d], #${id} svg[aria-label^="输入空间的三维视图"]`
  const wait3d = id => page.waitForFunction((sel) => {
    const el = document.querySelector(sel)
    return !!el && (el.tagName === 'CANVAS' ? el.width > 0 && el.height > 0 : el.querySelectorAll('polygon').length >= 576)
  }, surfaceSelector(id), { timeout: 6000 })
  /** 三维视图的稳定钩子：SVG 读元素，WebGL 读 canvas 上的 data-*；图例读输入空间卡片的 footer。 */
  const surfaceOverlay = (id) => view3d(id).evaluate((el) => {
    const canvas = el.tagName === 'CANVAS'
    const footer = el.closest('[data-demo-card="input-space"]')?.querySelector('[data-slot="card-footer"]')
    const endpointsRaw = el.getAttribute('data-boundary-endpoints') ?? ''
    const z05 = canvas
      ? [...el.parentElement.querySelectorAll('span')].find((s) => s.textContent.trim() === '0.5')
      : [...el.querySelectorAll('text')].find((s) => s.textContent.trim() === '0.5')
    return {
      kind: canvas ? 'canvas' : 'svg',
      renderer: el.getAttribute('data-surface-renderer'),
      plane: el.getAttribute('data-surface-plane'),
      height: el.getAttribute('data-plane-height'),
      boundary: el.getAttribute('data-surface-boundary'),
      endpoints: endpointsRaw ? endpointsRaw.split(',').map(Number) : [],
      aria: el.getAttribute('aria-label') ?? '',
      legend: footer?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      swatches: [...(footer?.querySelectorAll('[data-legend-swatch]') ?? [])].map((s) => s.getAttribute('data-legend-swatch')),
      planeFill: canvas ? 0 : el.querySelectorAll('[data-plane-fill]').length,
      boundaryLines: canvas ? 0 : el.querySelectorAll('[data-boundary-line]').length,
      // z 轴的 0.5 刻度：只有 sigmoid 视图强调（Canvas 用 text-neg/font-semibold，SVG 用 fill=var(--neg)）。
      z05: z05 ? {
        found: true,
        accent: canvas ? z05.className.includes('text-neg') : (z05.getAttribute('fill') ?? '').includes('neg'),
      } : { found: false, accent: false },
    }
  })
  const planeOk = (info) => info.renderer === (info.kind === 'canvas' ? 'canvas' : 'svg')
    && info.plane === '0.5' && info.height === '0.5' && info.boundary === 'true'
    && info.endpoints.length === 4 && info.endpoints.every(Number.isFinite)
    && info.aria.includes('函数值 = 0.5') && info.aria.includes('分界线')
    && info.legend.includes('函数值 = 0.5 平面') && info.swatches.includes('plane')
    && info.z05.found && info.z05.accent
    && (info.kind === 'canvas' || (info.planeFill >= 1 && info.boundaryLines >= 1))
  // 阶跃曲面（第 1/2/3 节）的三维视图：无平面、无交线、无平面标签/图例/aria 说明，也不挂 data-* 钩子。
  const noPlaneOk = (info) => info.renderer === (info.kind === 'canvas' ? 'canvas' : 'svg')
    && info.plane === null && info.height === null && info.boundary === null
    && info.endpoints.length === 0
    && !info.aria.includes('0.5') && !info.aria.includes('分界线')
    && !info.legend.includes('函数值 = 0.5 平面') && !info.swatches.includes('plane')
    && info.z05.found && !info.z05.accent
    && info.planeFill === 0 && info.boundaryLines === 0
  const legendHasPlane = async (id) => (await page.locator(`#${id} [data-demo-card="input-space"] [data-slot="card-footer"]`).innerText()).includes('函数值 = 0.5 平面')
  const dSwitch = switch3d('step-descent-lms')
  const dInfo = await surfaceInfo('step-descent-lms')
  // 梯度下降切到 3D 后：四个样本的目标是逻辑与 0001 → 点的高度必须是 0/0/0/1，与当前 sigmoid 曲面无关。
  check('descent-3d-targets', await targets3dOk('step-descent-lms', [0, 0, 0, 1], -3, 4), await markers3d('step-descent-lms'))
  await page.screenshot({ path: path.join(out, '07-descent.png') })
  if (dInfo.kind === 'canvas') {
    // 拖动旋转、Ctrl + 滚轮缩放、双击复位、方向键旋转：都通过轴标签的位置变化来确认。
    const canvas = view3d('step-descent-lms')
    // 卡片在演示区底部，先滚到视口中间，否则指针落不到画布上。
    await canvas.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await page.waitForTimeout(200)
    const box = await canvas.boundingBox()
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const moved = (a, b) => a.some((t, i) => t !== b[i])
    const t0 = await labelPositions('step-descent-lms')
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 60, cy - 20, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(600)
    const t1 = await labelPositions('step-descent-lms')
    check('surface-drag-rotates', moved(t0, t1), { before: t0[0], after: t1[0] })
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -200)
    await page.keyboard.up('Control')
    await page.waitForTimeout(600)
    const t2 = await labelPositions('step-descent-lms')
    check('surface-ctrl-wheel-zooms', moved(t1, t2), { before: t1[0], after: t2[0] })
    await canvas.dblclick()
    await page.waitForTimeout(400)
    const t3 = await labelPositions('step-descent-lms')
    check('surface-dblclick-resets', t3.every((t, i) => t === t0[i]), { before: t0[0], after: t3[0] })
    await canvas.focus()
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(400)
    const t4 = await labelPositions('step-descent-lms')
    check('surface-keyboard-rotates', moved(t3, t4), { before: t3[0], after: t4[0] })
    await page.keyboard.press('0')
    await page.waitForTimeout(300)
  }
  await dSwitch.click()
  check('descent-surface-2d', await view2d('step-descent-lms').count() === 1 && await view3d('step-descent-lms').count() === 0
    && await dSwitch.getAttribute('aria-pressed') === 'false' && await dSwitch.getAttribute('data-variant') === 'outline'
    && await page.locator('#step-descent-lms [data-demo-card="input-space"] [data-surface-plane]').count() === 0
    && !(await legendHasPlane('step-descent-lms')))
  // 平面视图：点同样按目标值编码（0001），没有"当前样本"虚线圈；训练后四行全对，没有红圈。
  const descent2d = await view2d('step-descent-lms').evaluate((svg) => ({
    dots: [...svg.querySelectorAll('circle[data-target]')].map((el) => ({
      index: Number(el.getAttribute('data-point-index')),
      target: Number(el.getAttribute('data-target')),
      out: Number(el.getAttribute('data-out')),
      fill: getComputedStyle(el).fill,
      stroke: getComputedStyle(el).stroke,
    })),
    mismatch: svg.querySelectorAll('[data-mismatch="true"]').length,
    current: svg.querySelectorAll('[data-current="true"]').length,
  }))
  check('descent-input-space-target-encoding', descent2d.dots.length === 4
    && descent2d.dots.map((d) => d.index).join() === '0,1,2,3'
    && descent2d.dots.map((d) => d.target).join('') === '0001'
    && descent2d.dots.every((d) => d.stroke === palette['--target'].stroke)
    && descent2d.dots[3].fill === palette['--target'].fill
    && descent2d.dots.slice(0, 3).every((d) => d.fill === palette['--panel'].fill)
    && descent2d.mismatch === 0 && descent2d.current === 0, descent2d)
  await dSwitch.click()
  await wait3d('step-descent-lms')
  // 第 4 节 3D（sigmoid）：0.5 平面/交线存在；重置回初始权重后交线端点改变（此前已训练到收敛）。
  const dPlaneBefore = await surfaceOverlay('step-descent-lms')
  await dLms.getByRole('button', { name: '重置', exact: true }).click()
  await page.waitForFunction((prev) => {
    const el = document.querySelector('#step-descent-lms canvas[data-surface3d], #step-descent-lms svg[aria-label^="输入空间的三维视图"]')
    return !!el && el.getAttribute('data-boundary-endpoints') !== prev
  }, dPlaneBefore.endpoints.join(','), { timeout: 6000 })
  const dPlaneAfter = await surfaceOverlay('step-descent-lms')
  check('surface-3d-plane-step-descent-lms', dInfo.ready && dInfo.labels.includes('函数值') && dInfo.labels.length >= 8
    && planeOk(dPlaneAfter) && dPlaneAfter.endpoints.join() !== dPlaneBefore.endpoints.join()
    && planeOk(dPlaneBefore),
    { before: dPlaneBefore, after: dPlaneAfter })
  for (const id of ['step-neuron-andor', 'step-perceptron-rule', 'step-hidden-repr']) {
    await jump(id)
    // 三维点按演示目标编码：先把预设回到期望（神经元/感知机「与」0001，隐藏表示「异或」0110）。
    const targetPreset = { 'step-neuron-andor': 'AND', 'step-perceptron-rule': 'AND', 'step-hidden-repr': 'xor' }[id]
    const presetButton = page.locator(`#${id} button[data-preset="${targetPreset}"]`)
    if (await presetButton.count()) {
      await presetButton.click()
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-pressed') === 'true', `#${id} button[data-preset="${targetPreset}"]`)
    }
    const toggle = switch3d(id)
    const before = await toggle.getAttribute('aria-pressed')
    const beforeVariant = await toggle.getAttribute('data-variant')
    await toggle.click()
    await wait3d(id)
    const info = await surfaceInfo(id)
    const plane = await surfaceOverlay(id)
    check(`surface-3d-${id}`, before === 'false' && beforeVariant === 'outline' && await toggle.getAttribute('aria-pressed') === 'true'
      && await toggle.getAttribute('data-variant') === 'default'
      && info.ready && info.labels.includes('函数值') && info.labels.length >= 8
      && !info.labels.includes('函数值 = 0.5') && noPlaneOk(plane),
      { before, beforeVariant, ...info, plane })
    // 三维点高度 = 目标值：神经元/感知机（AND）是 0001，隐藏表示（异或）是 0110。
    const expected3d = { 'step-neuron-andor': [0, 0, 0, 1], 'step-perceptron-rule': [0, 0, 0, 1], 'step-hidden-repr': [0, 1, 1, 0] }[id]
    // 等三维点的目标值同步到预设（Canvas 读 markerTargets，SVG 读圆点的 data-target）。
    await page.waitForFunction(([sel, want]) => {
      const el = document.querySelector(sel)
      if (!el) return false
      if (el.tagName === 'CANVAS') return el.dataset.markerTargets === want
      return [...el.querySelectorAll('g[data-point-index] circle[data-marker-point]')].map((c) => c.getAttribute('data-target')).join(',') === want
    }, [surfaceSelector(id), expected3d.join(',')], { timeout: 6000 })
    check(`surface-3d-targets-${id}`, await targets3dOk(id, expected3d, -0.5, 1.5), await markers3d(id))
    await toggle.click()
    await page.waitForFunction(([sel, two]) => {
      const el = document.querySelector(sel)
      return !el && document.querySelectorAll(two).length === 1
    }, [surfaceSelector(id), `#${id} svg[aria-label^="输入空间与"]`], { timeout: 6000 })
    check(`surface-2d-back-${id}`, await view2d(id).count() === 1 && await view3d(id).count() === 0
      && await toggle.getAttribute('aria-pressed') === 'false' && await toggle.getAttribute('data-variant') === 'outline'
      && await page.locator(`#${id} [data-demo-card="input-space"] [data-surface-plane]`).count() === 0
      && !(await legendHasPlane(id)))
  }
  // 最大缩放档位（Ctrl/⌘+滚轮或键盘 + 键）拖拽旋转：rAF 不能重复排帧（旧实现里 controls.update() 的 change 事件
  // 与 moved 续帧各排一帧，待执行回调指数增长；最大缩放时曲面铺满画布，渲染变贵，拖拽把整页拖死）。
  // 用键盘 '='（dolly(0.9)^12 → 被 minDistance 夹到 0.55 档）到达最近档位；统计拖拽 + 阻尼期间的 rAF 排帧数：
  // 有界（≤600）、停稳后不再排帧；并核对 data-surface-distance 钩子在最近档位约 0.55。
  await jump('step-neuron-andor')
  const zoomToggle = switch3d('step-neuron-andor')
  await zoomToggle.click()
  await wait3d('step-neuron-andor')
  const zoomCanvas = page.locator('#step-neuron-andor canvas[data-surface3d]')
  await zoomCanvas.focus()
  for (let i = 0; i < 12; i++) await page.keyboard.press('=')
  await page.waitForTimeout(500)
  const zoomStart = await page.evaluate(() => {
    const c = document.querySelector('#step-neuron-andor canvas[data-surface3d]')
    const orig = window.requestAnimationFrame.bind(window)
    window.__rafRestore = () => { window.requestAnimationFrame = orig }
    window.__rafCount = 0
    window.requestAnimationFrame = (cb) => { window.__rafCount++; return orig(cb) }
    return { distance: Number(c?.dataset.surfaceDistance ?? 0), rafCount: window.__rafCount }
  })
  await page.waitForTimeout(300)
  const rafBaseline = await page.evaluate(() => window.__rafCount)
  const zbox = await zoomCanvas.boundingBox()
  const zx = zbox.x + zbox.width / 2
  const zy = zbox.y + zbox.height / 2
  await page.mouse.move(zx, zy)
  await page.mouse.down()
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(zx + Math.sin(i / 2) * 60, zy + Math.cos(i / 2) * 30)
    await page.waitForTimeout(25)
  }
  await page.mouse.up()
  // 等阻尼停稳（rAF 计数连续 250ms 不变）；软件渲染下每帧较慢，给足 8s。
  let rafAfterSettle = 0
  let prevRaf = -1
  for (let i = 0; i < 32; i++) {
    await page.waitForTimeout(250)
    const cur = await page.evaluate(() => window.__rafCount)
    if (cur === prevRaf) { rafAfterSettle = cur; break }
    prevRaf = cur
    rafAfterSettle = cur
  }
  await page.waitForTimeout(450)
  const zoomAfter = await page.evaluate(() => {
    window.__rafRestore()
    return {
      rafCount: window.__rafCount,
      distance: Number(document.querySelector('#step-neuron-andor canvas[data-surface3d]')?.dataset.surfaceDistance ?? 0),
    }
  })
  await zoomToggle.click()
  await page.waitForFunction(() => {
    const step = document.getElementById('step-neuron-andor')
    return !!step?.querySelector('svg[aria-label^="输入空间与"]') && !step.querySelector('canvas[data-surface3d]')
  }, undefined, { timeout: 6000 })
  const zoomRunaway = {
    distanceStart: zoomStart.distance,
    distanceAfter: zoomAfter.distance,
    rafBeforeDrag: rafBaseline,
    rafAfterSettle,
    rafIdle: zoomAfter.rafCount,
    rafDuring: rafAfterSettle - rafBaseline,
    rafAfterIdle: zoomAfter.rafCount - rafAfterSettle,
  }
  check('surface-3d-zoom-no-runaway', zoomRunaway.distanceStart >= 0.5 && zoomRunaway.distanceStart <= 0.6
    && zoomRunaway.distanceAfter >= 0.5 && zoomRunaway.distanceAfter <= 0.6
    && zoomRunaway.rafDuring > 0 && zoomRunaway.rafDuring <= 600
    && zoomRunaway.rafAfterIdle <= 2, zoomRunaway)
  // WebGL 上下文丢失兜底：preventDefault → 停 rAF → 回退静态 SVG（step 无平面）；再切回二维确保干净。
  await jump('step-neuron-andor')
  const lossToggle = switch3d('step-neuron-andor')
  await lossToggle.click()
  await wait3d('step-neuron-andor')
  const lossErrorsBefore = report.errors.length
  const lossStarted = await page.evaluate(() => {
    const canvas = document.querySelector('#step-neuron-andor canvas[data-surface3d]')
    if (!canvas) return { dispatched: false, defaultPrevented: false, software: false, ratio: null }
    const event = new Event('webglcontextlost', { cancelable: true })
    const notCanceled = canvas.dispatchEvent(event)
    return {
      dispatched: true,
      defaultPrevented: event.defaultPrevented,
      notCanceled,
      software: canvas.dataset.surfaceSoftware === 'true',
      ratio: canvas.dataset.surfacePixelRatio ?? null,
    }
  })
  await page.waitForFunction(() => {
    const step = document.getElementById('step-neuron-andor')
    return !!step?.querySelector('svg[aria-label^="输入空间的三维视图"]') && !step.querySelector('canvas[data-surface3d]')
  }, undefined, { timeout: 6000 })
  const lossFallback = await page.evaluate(() => {
    const step = document.getElementById('step-neuron-andor')
    const svg = step?.querySelector('svg[aria-label^="输入空间的三维视图"]')
    const footer = step?.querySelector('[data-demo-card="input-space"] [data-slot="card-footer"]')
    return {
      svg: !!svg,
      canvas: step?.querySelectorAll('canvas[data-surface3d]').length ?? -1,
      renderer: svg?.getAttribute('data-surface-renderer') ?? null,
      aria: svg?.getAttribute('aria-label') ?? '',
      plane: step?.querySelectorAll('[data-demo-card="input-space"] [data-surface-plane]').length ?? -1,
      planeFill: svg?.querySelectorAll('[data-plane-fill]').length ?? -1,
      legendPlane: (footer?.innerText ?? '').includes('函数值 = 0.5 平面'),
      errors: [],
    }
  })
  await lossToggle.click()
  await page.waitForFunction(() => {
    const step = document.getElementById('step-neuron-andor')
    return !!step?.querySelector('svg[aria-label^="输入空间与"]')
      && !step.querySelector('canvas[data-surface3d]')
      && !step.querySelector('svg[aria-label^="输入空间的三维视图"]')
  }, undefined, { timeout: 6000 })
  const lossBack2d = await page.evaluate(() => {
    const step = document.getElementById('step-neuron-andor')
    const footer = step?.querySelector('[data-demo-card="input-space"] [data-slot="card-footer"]')
    const toggle = step?.querySelector('[data-demo-card="input-space"] button[aria-pressed]')
    return {
      pressed: toggle?.getAttribute('aria-pressed') ?? null,
      plane: step?.querySelectorAll('[data-demo-card="input-space"] [data-surface-plane]').length ?? -1,
      legendPlane: (footer?.innerText ?? '').includes('函数值 = 0.5 平面'),
      errors: [],
    }
  })
  lossFallback.errors = report.errors.slice(lossErrorsBefore)
  lossBack2d.errors = report.errors.slice(lossErrorsBefore)
  check('surface-3d-context-loss', lossStarted.dispatched && lossStarted.defaultPrevented && lossFallback.svg
    && lossFallback.canvas === 0 && lossFallback.renderer === 'svg'
    && !lossFallback.aria.includes('0.5') && !lossFallback.aria.includes('分界线')
    && lossFallback.plane === 0 && lossFallback.planeFill === 0 && !lossFallback.legendPlane
    && lossBack2d.pressed === 'false' && lossBack2d.plane === 0 && !lossBack2d.legendPlane
    && lossFallback.errors.length === 0 && lossBack2d.errors.length === 0,
    { started: lossStarted, fallback: lossFallback, back2d: lossBack2d })

  // 反向传播：1970 年代与 1986 两步；官方 Code Block 代码面板 12 行（逐样本训练步）；播完一整个训练步后损失表记一步。
  const backpropEras = [await era('step-backprop-stuck'), await era('step-backprop-bp')]
  check('backprop-steps', backpropEras[0] === '1970 年代' && backpropEras[1] === '1986', backpropEras)
  await jump('step-backprop-bp')
  const bp = page.locator('#step-backprop-bp')
  // 按链式法则展开到权重：从 E_k 到 a_k、g(in_k)、加权和、w_{j,k}；隐藏层同理到 in_j、w_{i,j}；逐步写中间导数，不写“代入”。
  // 推导里省略偏置（偏置单独写）；也不用“E_k → … 逐层展开 / 沿 … 用链式法则”这类箭头表述；删掉“修正误差不是修正量”一段。
  const bpDerivation = await bp.evaluate((step) => ({
    tex: [...step.querySelectorAll('.typeset.typeset-docs annotation')].map((a) => a.textContent).join('\n'),
    text: [...step.querySelectorAll('.typeset.typeset-docs')].map((el) => el.textContent).join(' ').replace(/\s+/g, ' '),
    displays: step.querySelectorAll('.typeset.typeset-docs .katex-display').length,
  }))
  check('backprop-derivation-expanded',
    bpDerivation.tex.includes('\\frac{\\partial E_k}{\\partial a_k}')
    && bpDerivation.tex.includes('\\frac{\\partial a_k}{\\partial w_{j,k}}')
    && bpDerivation.tex.includes('\\frac{\\partial g(in_k)}{\\partial w_{j,k}}')
    && bpDerivation.tex.includes('\\frac{\\partial a_j}{\\partial w_{i,j}}')
    && bpDerivation.tex.includes('\\frac{\\partial g(in_j)}{\\partial w_{i,j}}')
    && bpDerivation.tex.includes('\\sum_j w_{j,k}a_j')
    && bpDerivation.tex.includes('\\sum_i w_{i,j}a_i')
    && bpDerivation.tex.includes('\\text{链式法则}') && bpDerivation.tex.includes('\\text{加法法则}')
    && !bpDerivation.tex.includes('\\text{代入}') && !bpDerivation.text.includes('代入')
    && !bpDerivation.tex.includes("i'") && !bpDerivation.tex.includes("j'")
    && !bpDerivation.tex.includes('+ w_{j=0,k}') && !bpDerivation.tex.includes('+ w_{i=0,j}')
    && !bpDerivation.text.includes('修正误差不是修正量') && !bpDerivation.text.includes('逐层展开')
    && !bpDerivation.text.includes('写回加权和') && !bpDerivation.text.includes('再沿')
    && bpDerivation.text.includes('按链式法则展开')
    && !bpDerivation.tex.includes('y_k') && bpDerivation.text.includes('t_k')
    && !bpDerivation.text.includes('第 4 节的单神经元')
    && bpDerivation.tex.includes('\\frac12') && bpDerivation.displays >= 6,
    { displays: bpDerivation.displays, tex: bpDerivation.tex.slice(0, 700), text: bpDerivation.text.slice(0, 500) })
  /** 反向传播的代码布局：画布 → 调试条 → 代码 → 6 张卡片；返回几何和 DOM 顺序。 */
  const bpLayout = () => bp.evaluate((step) => {
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), left: +r.left.toFixed(1), right: +r.right.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1) }
    }
    const canvas = step.querySelector('canvas')
    const debug = step.querySelector('[data-debugbar]')
    const code = step.querySelector('[data-code-block="backprop"]')
    const cards = step.querySelector('[data-demo-cards]')
    const demo = step.querySelector('.demo-container')
    const follows = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING))
    return {
      canvas: box(canvas), debug: box(debug), code: box(code), cards: box(cards), demo: box(demo),
      order: {
        canvasBeforeDebug: follows(canvas, debug),
        debugBeforeCode: follows(debug, code),
        codeBeforeCards: follows(code, cards),
        debugBeforeCards: follows(debug, cards),
      },
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
    }
  })
  const bpOrigin = await bpLayout()
  // 用户要求：逐行播放时代码与画布同屏。DebugBar + 代码必须在画布之后、6 张小卡之前，且离画布足够近。
  check('backprop-code-between-canvas-and-cards', bpOrigin.order.canvasBeforeDebug && bpOrigin.order.debugBeforeCode
    && bpOrigin.order.codeBeforeCards && bpOrigin.order.debugBeforeCards
    && bpOrigin.canvas && bpOrigin.debug && bpOrigin.code && bpOrigin.cards && bpOrigin.demo
    && bpOrigin.canvas.bottom <= bpOrigin.debug.top + 1 && bpOrigin.debug.bottom <= bpOrigin.code.top + 1
    && bpOrigin.code.bottom <= bpOrigin.cards.top + 1
    && bpOrigin.code.top - bpOrigin.canvas.bottom >= 0 && bpOrigin.code.top - bpOrigin.canvas.bottom <= 200
    && !bpOrigin.overflow
    && bpOrigin.code.left >= bpOrigin.demo.left - 1 && bpOrigin.code.right <= bpOrigin.demo.right + 1
    && bpOrigin.debug.left >= bpOrigin.demo.left - 1 && bpOrigin.debug.right <= bpOrigin.demo.right + 1
    && bpOrigin.cards.left >= bpOrigin.demo.left - 1 && bpOrigin.cards.right <= bpOrigin.demo.right + 1, bpOrigin)
  const bpCode = bp.locator('[data-code-block="backprop"]')
  const codeLines = await bpCode.locator('[data-line]').count()
  check('backprop-code-lines', codeLines === BP_LINES && BP_LINES === 12, { codeLines, lines: BP_LINES })
  // 官方 Code Block：文件头标题、复制按钮、行号、底栏；逐行播放前不标当前行、不变暗。
  const bpCodeInitial = await bpCode.evaluate((block) => {
    const pre = block.querySelector('[data-slot="code-block-content"]')
    const lines = [...block.querySelectorAll('[data-slot="code-block-line"]')]
    return {
      title: block.querySelector('[data-slot="code-block-title"]')?.textContent.trim() ?? null,
      lines: lines.length,
      marked: lines.filter((el) => el.hasAttribute('data-highlighted')).length,
      highlighted: lines.filter((el) => el.getAttribute('data-variant') === 'highlighted').length,
      dimmed: lines.filter((el) => parseFloat(getComputedStyle(el).opacity) < 1).length,
      numbered: pre?.hasAttribute('data-numbered') ?? false,
      counterReset: pre?.style.counterReset ?? null,
      scrollable: !!pre && pre.scrollHeight > pre.clientHeight + 1,
      copy: block.querySelector('[data-slot="code-block-copy-button"]')?.getAttribute('aria-label') ?? null,
      footer: block.querySelector('[data-slot="code-block-footer"]')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    }
  })
  check('backprop-code-block', bpCodeInitial.title === 'train_step（反向传播示意）' && bpCodeInitial.lines === BP_LINES
    && bpCodeInitial.marked === 0 && bpCodeInitial.highlighted === 0 && bpCodeInitial.dimmed === 0
    && bpCodeInitial.numbered && bpCodeInitial.counterReset === 'line 0' && bpCodeInitial.scrollable
    && bpCodeInitial.copy === 'Copy' && bpCodeInitial.footer.includes('展示代码 · 浏览器不执行 Python'), bpCodeInitial)
  // 代码面板是单样本版本：渲染出来的文本与 code.ts 一致，不含 batch、for、len(、/ n，也不对 dW/db 做累加。
  const bpCodeText = await bpCode.locator('[data-slot="code-block-line-content"]').evaluateAll((els) => els.map((el) => el.textContent ?? '').join('\n'))
  const bpCodeRows = bpCodeText.split('\n')
  check('backprop-code-single-sample', bpCodeText === BACKPROP_CODE && bpCodeRows.length === BP_LINES
    && !/batch|for|len\(|\/ n/.test(bpCodeText) && !/dW_[jk]\s*\+=/.test(bpCodeText)
  && bpCodeRows[0].startsWith('def train_step(W_j, W_0j, W_k, W_0k, a_i, t, lr):')
  && bpCodeText.includes('in_j = a_i @ W_j + W_0j') && bpCodeText.includes('in_k = a_j @ W_k + W_0k')
  && bpCodeText.includes('dW_0j = d_j') && bpCodeText.includes('dW_0k = d_k')
  && bpCodeRows.at(-1).includes('W_j += lr * dW_j; W_0j += lr * dW_0j; W_k += lr * dW_k; W_0k += lr * dW_0k')
  && !/\bb_j\b|\bdb_j\b|\bb_k\b|\bdb_k\b/.test(bpCodeText),
    { rows: bpCodeRows.length, first: bpCodeRows[0], last: bpCodeRows.at(-1) })
  // 推导和演示之间有一张 2→2→2 的结构图：推导里的符号都标在它们在网络里的位置上。
  const structureFigure = await bp.locator('svg[aria-label^="2→2→2"]').evaluateAll((svgs) => svgs.map((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent.trim()).join('|')))
  check('backprop-network-figure', structureFigure.length === 1
    // 图里的下标用 tspan 排版，textContent 拼起来是 ai=1 这种形式。
    && ['ai=1', 'ai=2', 'aj=1', 'aj=2', 'ak=1', 'ak=2', 'wi=1,j=1', 'wj=1,k=1', 'wi=0,j=1', 'wj=0,k=1'].every((sym) => structureFigure[0].includes(sym)), structureFigure)
  // 真值表：四行半加器样本，初始权重下至少一行与目标不符（两个输出里任一不符即整行 ✗）。
  const bpRows = await bp.locator('table.truth tbody tr').count()
  const bpMismatch = await bp.locator('table.truth tbody tr[data-mismatch="true"]').count()
  check('backprop-truth-table', bpRows === 4 && bpMismatch >= 1, { bpRows, bpMismatch })
  // 样本按钮选中态用原生 default（当前是样本 1）；播放与重置各自独立，不在 ButtonGroup 里。
  const bpSampleState = () => bp.locator('button[data-sample]').evaluateAll((buttons) => buttons.map((b) => ({
    sample: Number(b.getAttribute('data-sample')), variant: b.getAttribute('data-variant'), pressed: b.getAttribute('aria-pressed'),
  })))
  const bpSamples0 = await bpSampleState()
  check('backprop-sample-selection', bpSamples0.length === 4 && bpSamples0[BP_DEFAULT_SAMPLE].variant === 'default' && bpSamples0[BP_DEFAULT_SAMPLE].pressed === 'true'
    && bpSamples0.filter((b, i) => i !== BP_DEFAULT_SAMPLE).every((b) => b.variant === 'outline' && b.pressed === 'false'), bpSamples0)
  const bpPlay = bp.getByRole('button', { name: '从头播放一遍训练步' })
  const bpReset = bp.getByRole('button', { name: '恢复初始权重' })
  check('backprop-play-reset-standalone', await bpPlay.getAttribute('data-variant') === 'outline' && await bpReset.getAttribute('data-variant') === 'outline'
    && await bpPlay.evaluate((el) => !el.closest('[data-slot="button-group"]')) && await bpReset.evaluate((el) => !el.closest('[data-slot="button-group"]')))
  // DebugBar（单步控制条）：重置/上一行/下一行是原生 outline，自动执行独立；空闲时也是 outline，播放中才 default。
  const debugBar = await bp.evaluate((step) => {
    const buttons = [...step.querySelectorAll('button')]
    const one = (label) => {
      const b = buttons.find((el) => el.textContent.trim() === label)
      return b ? { variant: b.getAttribute('data-variant'), pressed: b.getAttribute('aria-pressed'), inGroup: !!b.closest('[data-slot="button-group"]') } : null
    }
    return { reset: one('重置'), prev: one('上一行'), next: one('下一行'), auto: one('自动执行') }
  })
  check('debugbar-native-outline', debugBar.reset?.variant === 'outline' && debugBar.prev?.variant === 'outline' && debugBar.next?.variant === 'outline'
    && debugBar.auto?.variant === 'outline' && debugBar.auto?.pressed === 'false'
    && debugBar.reset.inGroup && debugBar.prev.inGroup && debugBar.next.inGroup && !debugBar.auto.inGroup, debugBar)
  // 损失卡片：E 读数是当前样本的损失；曲线记录每步更新后当前样本的损失（不是四样本平均）。
  const bpLossCopy = await bp.locator('[data-demo-card="loss"]').evaluate((card) => ({
    text: card.textContent.replace(/\s+/g, ' ').trim(),
    readout: card.querySelector('[data-loss-readout]')?.textContent.trim() ?? '',
    curve: card.querySelector('[data-loss-curve-label]')?.textContent.trim() ?? '',
    aria: card.querySelector('svg[role="img"]')?.getAttribute('aria-label') ?? '',
  }))
  check('backprop-loss-copy', bpLossCopy.text.includes('当前样本') && bpLossCopy.readout.includes('=') && bpLossCopy.readout.includes('?')
    && bpLossCopy.curve === '曲线：每步更新后当前样本的损失' && bpLossCopy.aria.includes('每步更新后当前样本的损失'), bpLossCopy)
  // 进度读数按 12 行代码计：开始时是行 0 / 12。
  const bpDebugText = async () => (await bp.locator('[data-debugbar] [role="status"]').textContent()).replace(/\s+/g, ' ').trim()
  const bpInitialProgress = await bpDebugText()
  check('backprop-progress-total', bpInitialProgress === `行 0 / ${BP_LINES}`, bpInitialProgress)
  // 记下初始权重、两张输入空间区域和不符行数，后面验证「恢复初始权重」是否真的全部复原。
  const bpWeights = () => bp.locator('canvas').evaluate((el) => {
    const w = el.__net.readWeights()
    return { W: w.W.map((row) => [...row]), b: w.b.map((row) => [...row]) }
  })
  const regionInitial = await bp.locator('[data-output-space]').evaluateAll((els) => els.map((el) => el.querySelector('[data-output-space-region] path')?.getAttribute('d') ?? ''))
  const bpWeights0 = await bpWeights()
  // 逐样本断言用的小工具：直接调用场景的 model.ts，按当前样本算期望值，并与四样本平均（旧整批实现）对照。
  const bpFmt = (v, digits) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(digits)
  const bpLossOf = (p, sample) => bpLoss(bpForward(p, sample.x, bpSigmoid).a[1], sample.t)
  const bpParams = (weights) => ({ sizes: BP_INITIAL.sizes, W: weights.W, b: weights.b })
  const bpExpectedStep = (weights, sample) => {
    const snap = bpStepSnapshot(bpParams(weights), sample)
    return { snap, after: bpLossOf({ sizes: BP_INITIAL.sizes, W: snap.W, b: snap.b }, sample) }
  }
  const bpBatchStep = (weights) => {
    const snaps = BP_SAMPLES.map((s) => bpStepSnapshot(bpParams(weights), s))
    const mean = (get) => snaps.reduce((sum, sn) => sum + get(sn), 0) / snaps.length
    return {
      err: [0, 1].map((k) => mean((sn) => sn.err[k])),
      deltaOut: [0, 1].map((k) => mean((sn) => sn.delta[1][k])),
      deltaHid: [0, 1].map((j) => mean((sn) => sn.delta[0][j])),
      after: snaps.map((sn, i) => bpLossOf({ sizes: BP_INITIAL.sizes, W: sn.W, b: sn.b }, BP_SAMPLES[i])).reduce((sum, v) => sum + v, 0) / snaps.length,
      W: snaps[0].W.map((row, l) => row.map((_, i) => mean((sn) => sn.W[l][i]))),
      b: snaps[0].b.map((row, l) => row.map((_, i) => mean((sn) => sn.b[l][i]))),
    }
  }
  const bpWeightsMatch = (weights, expectedW, expectedB) => weights.W.every((row, l) => row.every((v, i) => Math.abs(v - expectedW[l][i]) <= 1e-8))
    && weights.b.every((row, l) => row.every((v, i) => Math.abs(v - expectedB[l][i]) <= 1e-8))
  const bpPanel = () => bp.evaluate((step) => ({
    delta: Object.fromEntries([...step.querySelectorAll('[data-delta]')].map((el) => [el.getAttribute('data-delta'), el.textContent.trim()])),
    err: Object.fromEntries([...step.querySelectorAll('[data-err]')].map((el) => [el.getAttribute('data-err'), el.textContent.trim()])),
    readout: step.querySelector('[data-loss-readout]')?.textContent.trim() ?? '',
    lossSteps: Number(step.querySelector('[data-loss-steps]')?.getAttribute('data-loss-steps') ?? -1),
    progress: step.querySelector('[data-debugbar] [role="status"]')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
  }))
  const bpStepMatches = (panel, expected, batch, weights) => ({
    err: panel.err['k=1'] === bpFmt(expected.snap.err[0], 3) && panel.err['k=2'] === bpFmt(expected.snap.err[1], 3),
    deltaOut: panel.delta['k=1'] === bpFmt(expected.snap.delta[1][0], 4) && panel.delta['k=2'] === bpFmt(expected.snap.delta[1][1], 4),
    deltaHid: panel.delta['j=1'] === bpFmt(expected.snap.delta[0][0], 4) && panel.delta['j=2'] === bpFmt(expected.snap.delta[0][1], 4),
    weights: bpWeightsMatch(weights, expected.snap.W, expected.snap.b),
    readout: panel.readout.includes(bpFmt(expected.after, 4)),
    // 与整批平均（旧实现）对照：Δ、误差、权重、损失读数都不该是四个样本的平均。
    notBatch: panel.err['k=1'] !== bpFmt(batch.err[0], 3) && panel.delta['k=1'] !== bpFmt(batch.deltaOut[0], 4)
      && panel.delta['j=1'] !== bpFmt(batch.deltaHid[0], 4) && !bpWeightsMatch(weights, batch.W, batch.b)
      && !panel.readout.includes(bpFmt(batch.after, 4)),
  })
  const expectedStep1 = bpExpectedStep(bpWeights0, BP_SAMPLES[BP_DEFAULT_SAMPLE])
  const batchStep1 = bpBatchStep(bpWeights0)
  await playToEnd('step-backprop-bp', '从头播放一遍训练步')
  const lossSteps = await bp.locator('[data-loss-steps]').getAttribute('data-loss-steps')
  const step1Panel = await bpPanel()
  const step1Weights = await bpWeights()
  const step1Match = bpStepMatches(step1Panel, expectedStep1, batchStep1, step1Weights)
  check('backprop-one-step', lossSteps === '1' && step1Panel.progress === `行 ${BP_LINES} / ${BP_LINES}`, { lossSteps, progress: step1Panel.progress })
  // 单步只按当前样本（样本 4）：Δ/Err 是样本 4 的，权重是初始权重 + LR × 样本 4 的负梯度，不是整批平均。
  check('backprop-per-sample-delta', step1Panel.lossSteps === 1 && Object.values(step1Match).every(Boolean), { ...step1Match, panel: step1Panel })
  // 逐行播放到底：当前行（第 12 行）高亮并被自动滚进代码区可见范围，其它 11 行变暗。
  await page.waitForFunction((last) => {
    const step = document.querySelector('#step-backprop-bp')
    const block = step?.querySelector('[data-code-block="backprop"]')
    const pre = block?.querySelector('[data-slot="code-block-content"]')
    const lines = [...(block?.querySelectorAll('[data-line]') ?? [])]
    const index = lines.findIndex((el) => el.hasAttribute('data-highlighted'))
    if (!pre || index !== last) return false
    const preRect = pre.getBoundingClientRect()
    const lineRect = lines[index].getBoundingClientRect()
    return lineRect.top >= preRect.top - 1 && lineRect.bottom <= preRect.bottom + 1
  }, BP_LINES - 1)
  const bpCodeEnd = await bp.evaluate((step) => {
    const block = step.querySelector('[data-code-block="backprop"]')
    const pre = block.querySelector('[data-slot="code-block-content"]')
    const lines = [...block.querySelectorAll('[data-line]')]
    const index = lines.findIndex((el) => el.hasAttribute('data-highlighted'))
    const preRect = pre.getBoundingClientRect()
    const lineRect = lines[index]?.getBoundingClientRect()
    return {
      index,
      highlighted: lines.filter((el) => el.getAttribute('data-variant') === 'highlighted').length,
      dimmed: lines.filter((el) => parseFloat(getComputedStyle(el).opacity) < 1).length,
      inView: !!lineRect && lineRect.top >= preRect.top - 1 && lineRect.bottom <= preRect.bottom + 1,
      scrollTop: Math.round(pre.scrollTop),
    }
  })
  check('backprop-code-follows-playback', bpCodeEnd.index === BP_LINES - 1 && bpCodeEnd.highlighted === 1
    && bpCodeEnd.dimmed === BP_LINES - 1 && bpCodeEnd.inView && bpCodeEnd.scrollTop > 0, bpCodeEnd)
  // 两张输入空间卡片：分别是两个输出神经元的输出区域；训练一步后区域跟着权重变化。
  const spaceCards = bp.locator('[data-output-space]')
  const regionOf = () => spaceCards.evaluateAll((els) => els.map((el) => el.querySelector('[data-output-space-region] path')?.getAttribute('d') ?? ''))
  const spaceCount = await spaceCards.count()
  const regionD0 = await regionOf()
  // 初始权重下某一个输出神经元的输出可能整片都在 0.5 的同一侧（区域为空或铺满整张），两种都算正常。
  check('backprop-output-space-cards', spaceCount === 2 && regionD0.some((d) => d.length > 1000), { spaceCount, lengths: regionD0.map((d) => d.length) })
  const spaceTargets = await spaceCards.evaluateAll((els) => els.map((el) => ({
    dots: [...el.querySelectorAll('circle[data-target]')].map((c) => {
      const index = c.getAttribute('data-point-index')
      const ring = el.querySelector(`[data-mismatch="true"][data-point-index="${index}"]`)
      return {
        index: Number(index),
        target: Number(c.getAttribute('data-target')),
        out: Number(c.getAttribute('data-out')),
        fill: getComputedStyle(c).fill,
        stroke: getComputedStyle(c).stroke,
        mismatch: !!ring,
        mismatchStroke: ring ? getComputedStyle(ring).stroke : null,
      }
    }),
    current: [...el.querySelectorAll('[data-current="true"]')].map((c) => Number(c.getAttribute('data-point-index'))),
    legend: [...el.querySelectorAll('[data-slot="card-footer"] [data-legend-swatch]')].map((s) => s.getAttribute('data-legend-swatch')),
  })))
  // 两张输出空间卡片的点按各自输出神经元的目标值 t_k 编码：进位 t_1 = 0001、本位和 t_2 = 0110；
  // 点颜色只跟目标走，红圈只在当前输出与目标不符时出现；当前样本（样本 4）在两张卡片里都是虚线圈。
  check('backprop-output-space-target-encoding', spaceTargets.every((card, k) => {
    const expected = ['0001', '0110'][k]
    return card.dots.length === 4 && card.dots.map((d) => d.index).join() === '0,1,2,3'
      && card.dots.map((d) => d.target).join('') === expected
      && card.dots.every((d) => d.stroke === palette['--target'].stroke)
      && card.dots.filter((d) => d.target === 1).every((d) => d.fill === palette['--target'].fill)
      && card.dots.filter((d) => d.target === 0).every((d) => d.fill === palette['--panel'].fill)
      && card.dots.every((d) => d.mismatch === (d.target !== d.out))
      && card.dots.filter((d) => d.mismatch).every((d) => d.mismatchStroke === palette['--destructive'].stroke)
      && card.current.join() === String(BP_DEFAULT_SAMPLE)
      && card.legend.join() === 'target-1,target-0,mismatch,current'
  }), spaceTargets)
  // 换样本不清空已经积累的训练进度：损失曲线保留已完成步数，点刷新按钮才全量重置。
  const expectedStep2 = bpExpectedStep(step1Weights, BP_SAMPLES[1])
  const batchStep2 = bpBatchStep(step1Weights)
  await bp.getByRole('button', { name: /^样本 2/ }).click()
  await page.waitForTimeout(300)
  const lossStepsAfterSwitch = await bp.locator('[data-loss-steps]').getAttribute('data-loss-steps')
  check('sample-switch-keeps-progress', lossStepsAfterSwitch === '1', lossStepsAfterSwitch)
  await playToEnd('step-backprop-bp', '从头播放一遍训练步')
  const lossStepsAfterTwo = await bp.locator('[data-loss-steps]').getAttribute('data-loss-steps')
  const step2Panel = await bpPanel()
  const step2Weights = await bpWeights()
  const step2Match = bpStepMatches(step2Panel, expectedStep2, batchStep2, step2Weights)
  const regionD1 = await regionOf()
  check('backprop-output-space-updates', lossStepsAfterTwo === '2' && regionD1.some((d, i) => d !== regionD0[i]), { lossStepsAfterTwo })
  // 换成样本 2 之后再走一步：Δ/Err/权重按样本 2（基于上一步后的权重）算，而不是沿用样本 4 或整批平均。
  check('backprop-per-sample-switch', step2Panel.lossSteps === 2 && step2Panel.progress === `行 ${BP_LINES} / ${BP_LINES}`
    && Object.values(step2Match).every(Boolean), { ...step2Match, panel: step2Panel })
  // 恢复初始权重：画布权重、真值表、输入空间区域、损失曲线和 Δ 卡片一起回到初始状态，样本选择保持不变。
  await bpReset.click()
  await page.waitForTimeout(150)
  const bpResetState = await bp.evaluate((step) => ({
    weights: (() => { const w = step.querySelector('canvas').__net.readWeights(); return { W: w.W.map((row) => [...row]), b: w.b.map((row) => [...row]) } })(),
    lossSteps: step.querySelector('[data-loss-steps]')?.getAttribute('data-loss-steps'),
    lossReadout: step.querySelector('[data-loss-readout]')?.textContent.trim(),
    delta: [...step.querySelectorAll('[data-delta]')].map((el) => el.textContent.trim()),
    errK: [...step.querySelectorAll('[data-err]')].filter((el) => ['k=1', 'k=2'].includes(el.getAttribute('data-err'))).map((el) => el.textContent.trim()),
    mismatchRows: step.querySelectorAll('table.truth tbody tr[data-mismatch="true"]').length,
    currentRows: [...step.querySelectorAll('table.truth tbody tr')].map((row) => row.getAttribute('data-current') === 'true'),
    samples: [...step.querySelectorAll('button[data-sample]')].map((b) => b.getAttribute('aria-pressed')),
  }))
  const regionReset = await regionOf()
  check('backprop-reset-weights-synced', JSON.stringify(bpResetState.weights) === JSON.stringify(bpWeights0)
    && bpResetState.lossSteps === '0' && bpResetState.lossReadout.includes('?')
    && bpResetState.delta.length === 4 && bpResetState.delta.every((text) => text === '?') && bpResetState.errK.every((text) => text === '?')
    && bpResetState.mismatchRows === bpMismatch && regionReset.every((d, i) => d === regionInitial[i])
    && bpResetState.currentRows[1] === true && bpResetState.currentRows.filter(Boolean).length === 1
    && bpResetState.samples[1] === 'true' && bpResetState.samples.filter((v) => v === 'true').length === 1, bpResetState)
  // 点画布上的神经元：激活函数卡片切换到那个神经元，读数里的"层字母 = 序号"整段是下标。
  await bp.locator('canvas').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(250)
  const clickNeuron = async (layer, index) => {
    const at = await bp.locator('canvas').evaluate((el, [l, i]) => {
      const n = el.__net.units[l][i]
      const r = el.getBoundingClientRect()
      const s = r.width / el.__net.opts.width
      return { x: r.left + n.x * s, y: r.top + n.y * s }
    }, [layer, index])
    await page.mouse.click(at.x, at.y)
    await page.waitForTimeout(200)
    return (await bp.locator('[data-activation-readout]').textContent()).trim()
  }
  const readoutJ1 = await clickNeuron(0, 0)
  check('activation-card-follows-click', readoutJ1.includes('ⱼ₌₁'), readoutJ1)
  const readoutK2 = await clickNeuron(1, 1)
  check('activation-card-follows-click-again', readoutK2.includes('ₖ₌₂'), readoutK2)
  // 点画布上的输入开关：开关当场显示新值（换样本后不必等下一行才拨过去）。
  const switchBefore = await bp.locator('canvas').evaluate((el) => el.__net.inputs[0].value)
  const switchAt = await bp.locator('canvas').evaluate((el) => {
    const n = el.__net.inputs[0]
    const r = el.getBoundingClientRect()
    const s = r.width / el.__net.opts.width
    return { x: r.left + n.x * s, y: r.top + n.y * s }
  })
  await page.mouse.click(switchAt.x, switchAt.y)
  await page.waitForTimeout(200)
  const switchAfter = await bp.locator('canvas').evaluate((el) => ({ value: el.__net.inputs[0].value, shown: el.__net.inputs[0].shown }))
  check('input-switch-flips-immediately', switchAfter.value === 1 - switchBefore && switchAfter.shown === switchAfter.value, { switchBefore, switchAfter })
  // 自动训练：打开后连续训练，每完成一步自动换成下一个样本；再点一下停止。
  const lossStepsNow = async () => Number(await bp.locator('[data-loss-steps]').getAttribute('data-loss-steps'))
  const autoBefore = await lossStepsNow()
  await bp.getByRole('button', { name: '自动训练' }).click()
  await page.waitForFunction((target) => {
    const el = document.querySelector('#step-backprop-bp [data-loss-steps]')
    return Number(el?.getAttribute('data-loss-steps') ?? 0) >= target
  }, autoBefore + 2, { timeout: 40000 })
  const autoActive = await bp.getByRole('button', { name: '停止训练' }).evaluate((b) => ({ variant: b.getAttribute('data-variant'), pressed: b.getAttribute('aria-pressed') }))
  check('backprop-auto-toggle-active', autoActive.variant === 'default' && autoActive.pressed === 'true', autoActive)
  const autoDuring = await lossStepsNow()
  await bp.getByRole('button', { name: '停止训练' }).click()
  await page.waitForTimeout(1600)
  const autoAfter = await lossStepsNow()
  check('backprop-auto-train', autoDuring >= autoBefore + 2 && autoAfter <= autoDuring + 1, { autoBefore, autoDuring, autoAfter })
  await page.screenshot({ path: path.join(out, '08-backprop.png') })
  const autoIdle = await bp.getByRole('button', { name: '自动训练' }).evaluate((b) => ({ variant: b.getAttribute('data-variant'), pressed: b.getAttribute('aria-pressed') }))
  check('backprop-auto-toggle-idle', autoIdle.variant === 'outline' && autoIdle.pressed === 'false', autoIdle)
  // 自动训练停下时卡片保留最后一步的读数；换样本与恢复初始权重必须把「已算出」的标记一起清掉
  // （旧实现只重置控制器，自动训练留下的行号覆盖还在，Δ 与损失读数继续显示成已完成）。
  const autoStopped = await bp.evaluate((step) => ({
    delta: [...step.querySelectorAll('[data-delta]')].map((el) => el.textContent.trim()),
    loss: step.querySelector('[data-loss-readout]')?.textContent.trim(),
    lossSteps: step.querySelector('[data-loss-steps]')?.getAttribute('data-loss-steps'),
    sample: [...step.querySelectorAll('button[data-sample]')].findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
  }))
  check('backprop-auto-cards-show-last-step', autoStopped.delta.every((text) => text !== '?') && !autoStopped.loss.includes('?')
    && Number(autoStopped.lossSteps) >= autoBefore + 2, autoStopped)
  // 自动训练停下后点单步控制条的「下一行」：控制器重新接管，行 0 还没算到 Δ，卡片必须回到未算出的问号。
  await bp.getByRole('button', { name: '下一行' }).click()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-backprop-bp')
    const highlighted = [...step.querySelectorAll('[data-code-block="backprop"] [data-line]')].findIndex((el) => el.hasAttribute('data-highlighted'))
    return highlighted === 0 && step.querySelector('[data-delta="k=1"]')?.textContent.trim() === '?'
  })
  const afterStep = await bp.evaluate((step) => ({
    delta: [...step.querySelectorAll('[data-delta]')].map((el) => el.textContent.trim()),
    loss: step.querySelector('[data-loss-readout]')?.textContent.trim(),
    lossSteps: step.querySelector('[data-loss-steps]')?.getAttribute('data-loss-steps'),
    progress: step.querySelector('[data-debugbar] [role="status"]')?.textContent.replace(/\s+/g, ' ').trim(),
  }))
  check('backprop-step-after-auto-synced', afterStep.delta.every((text) => text === '?') && afterStep.loss.includes('?')
    && afterStep.lossSteps === autoStopped.lossSteps && afterStep.progress === `行 1 / ${BP_LINES}`, afterStep)
  const otherSample = autoStopped.sample === 0 ? 1 : 0
  await bp.locator(`button[data-sample="${otherSample}"]`).click()
  await page.waitForFunction((expected) => document.querySelector(`#step-backprop-bp button[data-sample="${expected}"]`)?.getAttribute('aria-pressed') === 'true', otherSample)
  await page.waitForTimeout(80)
  const afterSwitch = await bp.evaluate((step) => ({
    sample: [...step.querySelectorAll('button[data-sample]')].findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
    sampleVariants: [...step.querySelectorAll('button[data-sample]')].map((b) => b.getAttribute('data-variant')),
    delta: [...step.querySelectorAll('[data-delta]')].map((el) => el.textContent.trim()),
    loss: step.querySelector('[data-loss-readout]')?.textContent.trim(),
    lossSteps: step.querySelector('[data-loss-steps]')?.getAttribute('data-loss-steps'),
    currentRows: [...step.querySelectorAll('table.truth tbody tr')].map((row) => row.getAttribute('data-current') === 'true'),
    playback: step.querySelector('[data-playback-status]')?.getAttribute('data-playback-status'),
  }))
  check('backprop-sample-switch-synced', afterSwitch.sample === otherSample
    && afterSwitch.sampleVariants[otherSample] === 'default' && afterSwitch.sampleVariants.filter((v) => v === 'default').length === 1
    && afterSwitch.delta.every((text) => text === '?') && afterSwitch.loss.includes('?')
    && afterSwitch.lossSteps === autoStopped.lossSteps
    && afterSwitch.currentRows[otherSample] === true && afterSwitch.currentRows.filter(Boolean).length === 1
    && afterSwitch.playback === 'ready', afterSwitch)
  // 再点恢复初始权重：自动训练留下的行号覆盖不在了，卡片回到尚未执行，损失步数清零。
  await bpReset.click()
  await page.waitForTimeout(120)
  const afterAutoReset = await bp.evaluate((step) => ({
    weights: (() => { const w = step.querySelector('canvas').__net.readWeights(); return { W: w.W.map((row) => [...row]), b: w.b.map((row) => [...row]) } })(),
    lossSteps: step.querySelector('[data-loss-steps]')?.getAttribute('data-loss-steps'),
    loss: step.querySelector('[data-loss-readout]')?.textContent.trim(),
    delta: [...step.querySelectorAll('[data-delta]')].map((el) => el.textContent.trim()),
    mismatchRows: step.querySelectorAll('table.truth tbody tr[data-mismatch="true"]').length,
    currentRows: [...step.querySelectorAll('table.truth tbody tr')].map((row) => row.getAttribute('data-current') === 'true'),
  }))
  const regionReset2 = await regionOf()
  check('backprop-reset-after-auto', JSON.stringify(afterAutoReset.weights) === JSON.stringify(bpWeights0)
    && afterAutoReset.lossSteps === '0' && afterAutoReset.loss.includes('?') && afterAutoReset.delta.every((text) => text === '?')
    && afterAutoReset.mismatchRows === bpMismatch && regionReset2.every((d, i) => d === regionInitial[i])
    && afterAutoReset.currentRows[otherSample] === true && afterAutoReset.currentRows.filter(Boolean).length === 1, afterAutoReset)

  // 画布 → 调试条 → 代码 → 6 张卡片的布局在 560 / 900 / 1400 三档宽度都成立，且不产生横向溢出。
  const bpResponsive = []
  for (const width of [560, 900, 1400]) {
    if (width === 1400) await page.setViewportSize({ width: 1920, height: 1080 })
    await setContentWidth(width)
    await page.waitForTimeout(180)
    bpResponsive.push({ width, ...(await bpLayout()) })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await setContentWidth(900)
  await page.waitForTimeout(180)
  check('backprop-code-layout-responsive', bpResponsive.every((m) => !m.overflow && m.canvas && m.debug && m.code && m.cards && m.demo
    && m.order.canvasBeforeDebug && m.order.debugBeforeCode && m.order.codeBeforeCards
    && m.canvas.bottom <= m.code.top + 1
    && m.code.bottom <= m.cards.top + 1
    && m.code.top - m.canvas.bottom >= 0 && m.code.top - m.canvas.bottom <= 260
    && m.code.left >= m.demo.left - 1 && m.code.right <= m.demo.right + 1
    && m.debug.left >= m.demo.left - 1 && m.debug.right <= m.demo.right + 1
    && m.cards.left >= m.demo.left - 1 && m.cards.right <= m.demo.right + 1), bpResponsive)

  // MNIST 上的 MLP：1989 历史一步 → 回放 100 张完整快照；源码直接跟在回放演示下方（官方 Tabs + CodeBlock）。
  check('mnist-history', await era('step-mnist-history') === '1989'
    && await page.locator('#step-mnist-history svg[aria-label^="784 个输入值"]').count() === 1, await era('step-mnist-history'))
  await jump('step-mnist-replay')
  const mReplay = page.locator('#step-mnist-replay')
  /** MNIST 回放的派生状态：快照位置、样本、播放状态、网络读数与控件。 */
  const mnistState = () => mReplay.evaluate((step) => {
    const root = step.querySelector('[data-mnist-index]')
    const cur = root.__mnist?.current?.() ?? null
    const sampleButtons = [...root.querySelectorAll('button[data-sample]')]
    const selected = sampleButtons.findIndex((b) => b.getAttribute('aria-pressed') === 'true')
    const play = root.querySelector('button[aria-label="播放前向计算动画"]')
    const controls = [...root.querySelectorAll('[data-demo-controls] button')]
    const slider = root.querySelector('[data-mnist-slider] input[type="range"]')
    return {
      sample: root.getAttribute('data-mnist-sample'),
      index: root.getAttribute('data-mnist-index'),
      snapshot: root.getAttribute('data-mnist-snapshot'),
      status: root.getAttribute('data-mnist-status'),
      predict: root.getAttribute('data-mnist-predict'),
      target: root.getAttribute('data-mnist-target'),
      loss: root.getAttribute('data-mnist-loss'),
      selected,
      selectedVariant: sampleButtons[selected]?.getAttribute('data-variant'),
      sampleVariants: sampleButtons.map((b) => b.getAttribute('data-variant')),
      play: play ? { variant: play.getAttribute('data-variant'), pressed: play.getAttribute('aria-pressed'), inGroup: !!play.closest('[data-slot="button-group"]') } : null,
      controls: controls.map((b) => ({
        label: b.getAttribute('aria-label'),
        text: b.textContent.trim(),
        variant: b.getAttribute('data-variant'),
        inGroup: !!b.closest('[data-slot="button-group"]'),
      })),
      controlText: root.querySelector('[data-demo-controls]')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      slider: slider ? { name: slider.getAttribute('aria-label'), min: slider.getAttribute('min'), max: slider.getAttribute('max'), value: slider.value } : null,
      current: cur && { sample: cur.sample, predict: cur.predict, target: cur.target, loss: cur.loss, index: cur.index, snapshot: cur.snapshot },
    }
  })
  /** MNIST 回放面板的读数、滑块与曲线：快照下标 0..99（显示 1..100）、读数卡、滑块范围、曲线点数/刻度/进度。 */
  const mnistUi = () => mReplay.evaluate((step) => {
    const text = (sel) => step.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? null
    const readout = (key) => text(`[data-card-readout="${key}"]`)
    const input = step.querySelector('[data-mnist-slider] input[type="range"]')
    const curve = (name) => {
      const el = step.querySelector(`[data-curve="${name}"]`)
      if (!el) return null
      const polylines = [...el.querySelectorAll('polyline')].map((p) => (p.getAttribute('points') ?? '').trim().split(/\s+/).filter(Boolean).length)
      return {
        points: Number(el.getAttribute('data-points')),
        progress: Number(el.getAttribute('data-progress')),
        polylinePoints: polylines,
        xTicks: [...el.querySelectorAll('[data-x-tick]')].map((t) => t.textContent.trim()),
        xLabel: el.querySelector('[data-axis-label="x"]')?.textContent.trim() ?? null,
      }
    }
    const root = step.querySelector('[data-mnist-index]')
    const hooks = root?.__mnist
    const card = step.querySelector('[data-demo-card="readout"]')
    const content = card?.querySelector('[data-slot="card-content"]')
    const progressEl = card?.querySelector('[data-readout-progress]')
    const ticks = [...(card?.querySelectorAll('[data-readout-tick]') ?? [])]
    const verdictEl = card?.querySelector('[data-readout-verdict]')
    const predictEl = card?.querySelector('[data-card-readout="predict"]')
    const weightCanvas = step.querySelector('[data-weight-figure] canvas')
    return {
      dataIndex: root?.getAttribute('data-mnist-index') ?? null,
      dataSnapshot: root?.getAttribute('data-mnist-snapshot') ?? null,
      dataPredict: root?.getAttribute('data-mnist-predict') ?? null,
      dataTarget: root?.getAttribute('data-mnist-target') ?? null,
      dataLoss: root?.getAttribute('data-mnist-loss') ?? null,
      dataStatus: root?.getAttribute('data-mnist-status') ?? null,
      topSnapshot: text('[data-readout="snapshot"]'),
      topEpoch: text('[data-readout="epoch"]'),
      topAcc: text('[data-readout="acc"]'),
      oldReadoutHooks: ['index', 'line', 'weights'].filter((name) => step.querySelector(`[data-readout="${name}"]`)).length,
      readout: {
        snapshot: readout('snapshot'),
        step: readout('step'),
        epoch: readout('epoch'),
        acc: readout('acc'),
        trainLoss: readout('train-loss'),
        sampleLoss: readout('sample-loss'),
        predict: readout('predict'),
      },
      weightSnapshot: weightCanvas?.getAttribute('data-weight-snapshot') ?? null,
      slider: input ? {
        name: input.getAttribute('aria-label'),
        min: input.getAttribute('min'),
        max: input.getAttribute('max'),
        value: input.value,
      } : null,
      curves: { loss: curve('loss'), acc: curve('acc') },
      readoutCard: {
        progress: progressEl ? {
          role: progressEl.getAttribute('role'),
          label: progressEl.getAttribute('aria-label'),
          min: progressEl.getAttribute('aria-valuemin'),
          max: progressEl.getAttribute('aria-valuemax'),
          now: progressEl.getAttribute('aria-valuenow'),
        } : null,
        ticks: ticks.map((el) => el.getAttribute('data-readout-tick')),
        verdict: verdictEl?.textContent.trim() ?? null,
        verdictState: verdictEl?.getAttribute('data-readout-verdict') ?? null,
        predictText: predictEl?.textContent ?? null,
        predictTone: predictEl?.querySelector('span')?.className ?? null,
        hooks: [...(card?.querySelectorAll('[data-card-readout]') ?? [])].map((el) => el.getAttribute('data-card-readout')),
        overflow: content ? {
          x: content.scrollWidth - content.clientWidth,
          y: content.scrollHeight - content.clientHeight,
        } : null,
      },
      total: hooks?.steps ?? null,
      traceSteps: hooks?.traceSteps ?? null,
      replaySteps: hooks?.replaySteps?.length ?? null,
      replayEpoch: hooks?.replayEpoch?.length ?? null,
      replayAcc: hooks?.replayAcc?.length ?? null,
      replayLoss: hooks?.replayLoss?.length ?? null,
      replayLossSmooth: hooks?.replayLossSmooth?.length ?? null,
    }
  })
  const mInit = await mnistState()
  // 100 张完整快照：状态行“快照 1 / 100”、滑块 0..99、读数卡 1-based、两条曲线的 100 个点与 1/26/51/76/100 刻度。
  const mStartUi = await mnistUi()
  check('mnist-replay-100', mStartUi.total === 100 && mStartUi.traceSteps === 100
    && mStartUi.replaySteps === 100 && mStartUi.replayEpoch === 100 && mStartUi.replayAcc === 100
    && mStartUi.replayLoss === 100 && mStartUi.replayLossSmooth === 100
    && mStartUi.topSnapshot === '快照 1 / 100' && mStartUi.topEpoch === '轮次 1' && mStartUi.topAcc === '累计准确率 0.0000'
    && mStartUi.readout.snapshot === '1 / 100'
    && mStartUi.readout.step === '1' && mStartUi.readout.epoch === '1'
    && mStartUi.slider?.name === '快照' && mStartUi.slider?.min === '0' && mStartUi.slider?.max === '99' && mStartUi.slider?.value === '0'
    && mStartUi.curves.loss?.points === 100 && mStartUi.curves.acc?.points === 100
    && mStartUi.curves.loss?.polylinePoints[0] === 100 && mStartUi.curves.acc?.polylinePoints[0] === 100
    && mStartUi.curves.loss?.progress === 0 && mStartUi.curves.acc?.progress === 0
    && mStartUi.curves.loss?.xTicks.join() === '1,26,51,76,100' && mStartUi.curves.acc?.xTicks.join() === '1,26,51,76,100'
    && mStartUi.curves.loss?.xLabel === '快照' && mStartUi.curves.acc?.xLabel === '快照'
    && mStartUi.oldReadoutHooks === 0,
    { ...mStartUi, replayLoss: mStartUi.replayLoss, replayLossSmooth: mStartUi.replayLossSmooth })
  // 一次前向：输入图 → 第一层权重（4 排 × 8 列）→ 隐藏输出（8 列 × 4 行）→ 输出条；权重图与隐藏格都在同一行，图例在内部。
  const mForward = await mReplay.evaluate((step) => {
    const network = step.querySelector('[data-network]')
    const flow = network?.querySelector('[data-forward-flow]')
    const figures = [...(flow?.querySelectorAll(':scope > figure') ?? [])]
    const weightFig = network?.querySelector('[data-weight-figure]')
    const canvas = weightFig?.querySelector('canvas')
    const hiddenUnit = network?.querySelector('[data-hidden-unit]')
    const hiddenGrid = hiddenUnit?.parentElement ?? null
    const follows = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING))
    const captions = figures.map((f) => f.querySelector('figcaption')?.textContent.replace(/\s+/g, ' ').trim() ?? '')
    return {
      network: !!network,
      figureCount: figures.length,
      weightIndex: figures.indexOf(weightFig),
      captions,
      canvas: canvas ? {
        width: canvas.width,
        height: canvas.height,
        snapshot: canvas.getAttribute('data-weight-snapshot'),
        aria: canvas.getAttribute('aria-label') ?? '',
      } : null,
      hiddenUnits: network?.querySelectorAll('[data-hidden-unit]').length ?? 0,
      hiddenCols: hiddenGrid ? getComputedStyle(hiddenGrid).gridTemplateColumns.split(' ').length : 0,
      hiddenRows: hiddenGrid ? getComputedStyle(hiddenGrid).gridTemplateRows.split(' ').length : 0,
      inputBeforeWeight: follows(figures[0], weightFig),
      weightBeforeHidden: follows(weightFig, hiddenUnit),
      legend: network?.querySelector('[data-weight-legend]')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      cards: [...step.querySelectorAll('[data-demo-card]')].map((c) => c.getAttribute('data-demo-card')),
      weightsCard: step.querySelectorAll('[data-demo-card="weights"]').length,
    }
  })
  check('mnist-forward-layout', mForward.network && mForward.figureCount === 4 && mForward.weightIndex === 1
    && mForward.inputBeforeWeight && mForward.weightBeforeHidden
    && mForward.captions.some((t) => t.startsWith('输入')) && mForward.captions.some((t) => t.startsWith('第一层权重'))
    && mForward.captions.some((t) => t.startsWith('隐藏输出')) && mForward.captions.some((t) => t.startsWith('输出'))
    && mForward.canvas?.width === 245 && mForward.canvas?.height === 121 && mForward.canvas?.snapshot === '0'
    && mForward.canvas?.aria.includes('第一层权重') && mForward.canvas?.aria.includes('32 个隐藏神经元')
    && mForward.hiddenUnits === 32 && mForward.hiddenCols === 8 && mForward.hiddenRows === 4
    && mForward.legend.includes('每个隐藏神经元的 784 个权重排成一张 28×28 的图')
    && mForward.legend.includes('正') && mForward.legend.includes('负') && mForward.legend.includes('越深绝对值越大')
    && mForward.legend.includes('三角') && mForward.legend.includes('目标')
    && mForward.cards.join() === 'curve-loss,curve-acc,readout' && mForward.weightsCard === 0,
    { ...mForward, legend: mForward.legend.slice(0, 120) })
  // 第一层权重图：悬停/键盘聚焦触发官方 HoverCard，弹出 2 倍放大版（490×242；主图仍 245×121，不改变布局）。
  const weightTrigger = mReplay.locator('[data-weight-zoom-trigger]')
  const zoomState = () => page.evaluate(() => {
    const step = document.getElementById('step-mnist-replay')
    const popup = document.querySelector('[data-weight-zoom]')
    const zoomCanvas = popup?.querySelector('[data-weight-zoom-canvas]')
    const trigger = step?.querySelector('[data-weight-zoom-trigger]')
    const main = step?.querySelector('[data-weight-figure] canvas')
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }
    }
    return {
      open: !!popup && popup.getClientRects().length > 0,
      popup: box(popup),
      popupSnapshot: popup?.getAttribute('data-weight-snapshot') ?? null,
      popupText: popup?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      buttons: popup?.querySelectorAll('button').length ?? 0,
      canvas: zoomCanvas ? {
        hook: zoomCanvas.hasAttribute('data-weight-zoom-canvas'),
        attrW: zoomCanvas.width,
        attrH: zoomCanvas.height,
        snapshot: zoomCanvas.getAttribute('data-weight-snapshot'),
        box: box(zoomCanvas),
      } : null,
      trigger: trigger ? {
        tag: trigger.tagName,
        label: trigger.getAttribute('aria-label') ?? '',
        cursor: getComputedStyle(trigger).cursor,
        focusable: trigger.tabIndex >= 0,
        active: document.activeElement === trigger,
      } : null,
      main: main ? {
        attrW: main.width,
        attrH: main.height,
        snapshot: main.getAttribute('data-weight-snapshot'),
        box: box(main),
      } : null,
      viewport: { w: innerWidth, h: innerHeight },
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    }
  })
  const waitZoomOpen = () => page.waitForFunction(() => {
    const el = document.querySelector('[data-weight-zoom]')
    return !!el && el.getClientRects().length > 0
  }, undefined, { timeout: 6000 })
  const waitZoomClosed = () => page.waitForFunction(() => {
    const el = document.querySelector('[data-weight-zoom]')
    return !el || el.getClientRects().length === 0
  }, undefined, { timeout: 6000 })
  const zoomInitial = await zoomState()
  await weightTrigger.hover()
  await waitZoomOpen()
  const zoomHover0 = await zoomState()
  await page.mouse.move(0, 0)
  await waitZoomClosed()
  const zoomClosed0 = await zoomState()
  // Base UI 的 focus 打开要求 :focus-visible；用键盘 Tab 从滑块移到触发区，而不是脚本 .focus()。
  await mReplay.locator('[data-mnist-slider] input[type="range"]').focus()
  await page.keyboard.press('Tab')
  await waitZoomOpen()
  const zoomFocus0 = await zoomState()
  await page.evaluate(() => document.activeElement?.blur())
  await waitZoomClosed()
  const zoomBlur0 = await zoomState()
  // 用滑块键逐张跳到 51 / 99：读数与 100 张快照一一对应（1-based：第 52 / 100 张）。
  const mSlider = mReplay.locator('[data-mnist-slider] input[type="range"]')
  const mSeek = async (target) => {
    await mSlider.focus()
    await page.keyboard.press('Home')
    for (let i = 0; i < target; i++) await page.keyboard.press('ArrowRight')
    await page.waitForFunction((expected) => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-index') === String(expected), target)
  }
  await mSeek(51)
  const mMidUi = await mnistUi()
  await weightTrigger.hover()
  await waitZoomOpen()
  const zoomHover51 = await zoomState()
  await page.screenshot({ path: path.join(out, 'mnist-weight-hover.png') })
  await page.mouse.move(0, 0)
  await waitZoomClosed()
  const zoomClosed51 = await zoomState()
  const zoomFits = (s) => s.open && s.popup && s.canvas && s.main
    && s.popup.left >= -1 && s.popup.right <= s.viewport.w + 1
    && s.popup.top >= -1 && s.popup.bottom <= s.viewport.h + 1
    && s.canvas.hook && s.canvas.attrW === 490 && s.canvas.attrH === 242
    && s.canvas.box.left >= s.popup.left - 1 && s.canvas.box.right <= s.popup.right + 1
    && s.canvas.box.width > s.main.box.width * 1.5 && s.main.attrW === 245 && s.main.attrH === 121
    && s.docOverflow === false
  const zoomBase = (s) => zoomFits(s) && s.popupSnapshot === '0' && s.main.snapshot === '0'
    && s.canvas.snapshot === '0' && s.popupText.includes('第一层权重') && s.popupText.includes('快照 1 / 100')
    && s.buttons === 0 && Math.abs(s.canvas.attrW / s.canvas.attrH - 490 / 242) < 0.02
  check('mnist-weight-zoom', zoomInitial.open === false && zoomInitial.trigger?.tag === 'BUTTON'
    && zoomInitial.trigger.label.includes('放大查看第一层权重图') && zoomInitial.trigger.label.includes('第 1 / 100 张快照')
    && zoomInitial.trigger.cursor === 'zoom-in' && zoomInitial.trigger.focusable
    && zoomInitial.main.attrW === 245 && zoomInitial.main.attrH === 121 && zoomInitial.main.snapshot === '0'
    && zoomBase(zoomHover0) && zoomClosed0.open === false
    && zoomFocus0.open === true && zoomFocus0.trigger?.active === true && zoomBase(zoomFocus0) && zoomBlur0.open === false
    && zoomFits(zoomHover51) && zoomHover51.popupSnapshot === '51' && zoomHover51.main.snapshot === '51'
    && zoomHover51.canvas.snapshot === '51' && zoomHover51.popupText.includes('快照 52 / 100')
    && zoomHover51.trigger.label.includes('第 52 / 100 张快照') && zoomClosed51.open === false,
    { initial: zoomInitial, hover0: zoomHover0, closed0: zoomClosed0, focus0: zoomFocus0, blur0: zoomBlur0, hover51: zoomHover51, closed: zoomClosed51 })
  await mSeek(99)
  const mEndUi = await mnistUi()
  await mReplay.locator('button[data-sample="5"]').click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-sample') === '5')
  const mEndSample5 = await mnistState()
  const mEnd5Ui = await mnistUi()
  // 第 1 / 52 / 100 张快照的读数：训练步、轮次、acc、原始损失；预测与目标按样本/快照变化。
  check('mnist-replay-sampling',
    mStartUi.dataIndex === '0' && mStartUi.dataSnapshot === '0' && mStartUi.dataPredict === '3' && mStartUi.dataTarget === '0'
    && mStartUi.topSnapshot === '快照 1 / 100' && mStartUi.readout.snapshot === '1 / 100'
    && mStartUi.readout.step === '1' && mStartUi.readout.epoch === '1'
    && mStartUi.readout.acc === '0.0000' && mStartUi.readout.trainLoss === '1.279332'
    && mStartUi.readout.sampleLoss === '0.8807' && mStartUi.readout.predict === '3 / 0' && mStartUi.weightSnapshot === '0'
    && mMidUi.dataIndex === '51' && mMidUi.dataSnapshot === '51' && mMidUi.topSnapshot === '快照 52 / 100'
    && mMidUi.readout.snapshot === '52 / 100' && mMidUi.readout.step === '180000' && mMidUi.readout.epoch === '3'
    && mMidUi.readout.acc === '0.9323' && mMidUi.readout.trainLoss === '0.000001'
    && mMidUi.readout.predict === `${mMidUi.dataPredict} / ${mMidUi.dataTarget}`
    && Number(mMidUi.dataLoss).toFixed(4) === mMidUi.readout.sampleLoss && mMidUi.weightSnapshot === '51'
    && mMidUi.curves.acc?.progress === 51 && mMidUi.curves.loss?.progress === 51
    && mEndUi.dataIndex === '99' && mEndUi.dataSnapshot === '99' && mEndUi.topSnapshot === '快照 100 / 100'
    && mEndUi.readout.snapshot === '100 / 100' && mEndUi.readout.step === '360000' && mEndUi.readout.epoch === '6'
    && mEndUi.readout.acc === '0.9441' && mEndUi.readout.trainLoss === '0.000357'
    && mEndUi.dataPredict === '0' && mEndUi.dataTarget === '0' && mEndUi.readout.predict === '0 / 0'
    && mEndUi.readout.sampleLoss === '0.0000' && mEndUi.weightSnapshot === '99'
    && mEndUi.curves.acc?.progress === 99 && mEndUi.curves.loss?.progress === 99
    && mEndSample5.predict === '6' && mEndSample5.target === '5'
    && mEndSample5.current?.predict === 6 && mEndSample5.current?.target === 5
    && mEnd5Ui.readout.snapshot === '100 / 100' && mEnd5Ui.readout.predict === '6 / 5'
    && mEnd5Ui.readout.sampleLoss === '0.9002' && mEnd5Ui.weightSnapshot === '99',
    { start: mStartUi.readout, mid: mMidUi.readout, end: mEndUi.readout, sample5: { predict: mEndSample5.predict, target: mEndSample5.target, readout: mEnd5Ui.readout } })
  // 读数卡：1-based 快照进度（1→100）、每 10 张一个刻度、5 个指标、判定徽章；7 个读数钩子各一次；内容不溢出卡片。
  check('mnist-readout-card',
    mStartUi.readoutCard.progress?.role === 'progressbar'
    && mStartUi.readoutCard.progress?.label === '快照进度'
    && mStartUi.readoutCard.progress?.min === '0' && mStartUi.readoutCard.progress?.max === '100' && mStartUi.readoutCard.progress?.now === '1'
    && mStartUi.readoutCard.ticks.join() === '10,20,30,40,50,60,70,80,90,100'
    && mStartUi.readoutCard.verdict === '不符' && mStartUi.readoutCard.verdictState === 'mismatch'
    && mStartUi.readoutCard.predictText === '3 / 0' && mStartUi.readoutCard.predictTone?.includes('text-destructive')
    && mStartUi.readoutCard.hooks.join() === 'snapshot,step,epoch,acc,train-loss,sample-loss,predict'
    && new Set(mStartUi.readoutCard.hooks).size === 7
    && mStartUi.readoutCard.overflow && mStartUi.readoutCard.overflow.x <= 2 && mStartUi.readoutCard.overflow.y <= 2
    && mEndUi.readoutCard.progress?.now === '100'
    && mEndUi.readoutCard.verdict === '相符' && mEndUi.readoutCard.verdictState === 'match'
    && mEndUi.readoutCard.predictText === '0 / 0' && mEndUi.readoutCard.predictTone?.includes('text-target')
    && mEndUi.readoutCard.overflow && mEndUi.readoutCard.overflow.x <= 2 && mEndUi.readoutCard.overflow.y <= 2
    && mEnd5Ui.readoutCard.progress?.now === '100'
    && mEnd5Ui.readoutCard.verdict === '不符' && mEnd5Ui.readoutCard.verdictState === 'mismatch'
    && mEnd5Ui.readoutCard.predictText === '6 / 5' && mEnd5Ui.readoutCard.predictTone?.includes('text-destructive')
    && mEnd5Ui.readoutCard.overflow && mEnd5Ui.readoutCard.overflow.x <= 2 && mEnd5Ui.readoutCard.overflow.y <= 2,
    { start: mStartUi.readoutCard, end: mEndUi.readoutCard, sample5: mEnd5Ui.readoutCard })
  // 切到样本 0 并换样本：换样本保留快照位置；重置回到第 1 张且保留样本选择。
  await mReplay.locator('button[data-sample="0"]').click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-sample') === '0')
  await mReplay.locator('button[data-sample="3"]').click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-sample') === '3')
  const mHold = await mnistState()
  check('mnist-sample-switch-holds-progress', mHold.sample === '3' && mHold.selected === 3 && mHold.selectedVariant === 'default'
    && mHold.index === '99' && mHold.status === 'ready'
    && mHold.current?.sample === 3 && String(mHold.current.predict) === mHold.predict && String(mHold.current.target) === mHold.target, mHold)
  await mReplay.getByRole('button', { name: '重置' }).click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-index') === '0')
  const mReset = await mnistState()
  check('mnist-reset-synced', mReset.index === '0' && mReset.snapshot === '0' && mReset.status === 'ready' && mReset.sample === '3' && mReset.selected === 3
    && mReset.current?.snapshot === 0 && String(mReset.current.predict) === mReset.predict && String(mReset.current.target) === mReset.target, mReset)
  await mReplay.locator('button[data-sample="0"]').click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-sample') === '0')
  // 控件：只留播放/暂停、重置、样本按钮与快照滑块；没有步进、速度、下一快照、行读数。
  check('mnist-toolbar', mInit.play?.variant === 'outline' && mInit.play.pressed === 'false' && !mInit.play.inGroup
    && mInit.controls.length === 12
    && mInit.controls.some((c) => c.label === '播放前向计算动画' && c.variant === 'outline' && !c.inGroup)
    && mInit.controls.some((c) => c.text === '重置' && c.variant === 'outline')
    && mInit.controls.filter((c) => c.inGroup).length === 0
    && !['步进', '速度', '下一快照', '回放位置', '行 0', '行 1', '重放'].some((text) => mInit.controlText.includes(text))
    && mInit.slider?.name === '快照' && mInit.slider?.min === '0' && mInit.slider?.max === '99' && mInit.slider?.value === '0',
    { controls: mInit.controls, controlText: mInit.controlText })
  check('mnist-sample-selection', mInit.sample === '0' && mInit.selected === 0 && mInit.selectedVariant === 'default'
    && mInit.sampleVariants.filter((v) => v === 'default').length === 1 && mInit.sampleVariants.filter((v) => v === 'outline').length === 9, mInit.sampleVariants)
  // 换样本：按钮选中态、网络读数与目标一起切到新样本；快照位置保持不动。
  await mReplay.locator('button[data-sample="1"]').click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-sample') === '1')
  const mSample2 = await mnistState()
  check('mnist-sample-switch-synced', mSample2.sample === '1' && mSample2.selected === 1 && mSample2.selectedVariant === 'default'
    && mSample2.sampleVariants.filter((v) => v === 'default').length === 1
    && mSample2.current?.sample === 1 && String(mSample2.current.predict) === mSample2.predict && String(mSample2.current.target) === mSample2.target
    && mSample2.current.loss.toFixed(6) === mSample2.loss && mSample2.index === '0' && mSample2.status === 'ready', mSample2)
  await mReplay.locator('button[data-sample="0"]').click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-sample') === '0')
  // 播放：固定节奏自动前进；播放中点一下暂停；从 98 播到 99 自动停在末尾。
  const mPlay = mReplay.locator('button[aria-label="播放前向计算动画"]')
  await mPlay.click()
  await page.waitForFunction(() => {
    const root = document.querySelector('#step-mnist-replay [data-mnist-index]')
    return root?.getAttribute('data-mnist-index') === '1' && root.getAttribute('data-mnist-status') === 'playing'
  }, undefined, { timeout: 6000 })
  const mPlaying = await mnistState()
  await mPlay.click()
  await page.waitForFunction(() => {
    const root = document.querySelector('#step-mnist-replay [data-mnist-index]')
    return root?.getAttribute('data-mnist-index') !== null && root.getAttribute('data-mnist-status') === 'ready'
  }, undefined, { timeout: 6000 })
  const mPaused = await mnistState()
  await mReplay.getByRole('button', { name: '重置' }).click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-index') === '0')
  await mSeek(98)
  await mPlay.click()
  await page.waitForFunction(() => {
    const root = document.querySelector('#step-mnist-replay [data-mnist-index]')
    return root?.getAttribute('data-mnist-index') === '99' && root.getAttribute('data-mnist-status') === 'complete'
  }, undefined, { timeout: 6000 })
  const mEnded = await mnistState()
  check('mnist-playback', mPlaying.play?.pressed === 'true' && mPlaying.play?.variant === 'default' && mPlaying.status === 'playing'
    && mPlaying.index === '1' && mPlaying.snapshot === '1'
    && mPaused.play?.pressed === 'false' && mPaused.play?.variant === 'outline' && mPaused.status === 'ready'
    && Number(mPaused.index) >= 1
    && mEnded.index === '99' && mEnded.snapshot === '99' && mEnded.status === 'complete'
    && mEnded.play?.pressed === 'false' && mEnded.play?.variant === 'outline'
    && !mInit.controls.some((c) => ['步进', '下一快照'].includes(c.text)),
    { playing: mPlaying, paused: mPaused, ended: mEnded })
  await mReplay.getByRole('button', { name: '重置' }).click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-index') === '0')
  check('mnist-units', await mReplay.locator('[data-hidden-unit]').count() === 32 && await mReplay.locator('[data-output-unit]').count() === 10)
  // 源码直接放在回放步骤演示之后：官方 Tabs + CodeBlock，没有单独的「读懂代码」步骤与「源码浏览器」卡片/说明。
  const mPlacement = await mReplay.evaluate((step) => {
    const after = step.querySelector('[data-step-after]')
    const source = after?.querySelector('[data-source-tabs]')
    const network = step.querySelector('[data-network]')
    const cards = [...step.querySelectorAll('[data-demo-card]')]
    const bottom = (el) => (el ? el.getBoundingClientRect().bottom : -Infinity)
    const top = (el) => (el ? el.getBoundingClientRect().top : Infinity)
    return {
      after: !!after,
      sourceInAfter: !!source,
      demoBeforeAfter: !!network && bottom(network) <= top(after) + 1,
      cardsBeforeAfter: cards.length > 0 && Math.max(...cards.map(bottom)) <= top(after) + 1,
      sourceNotCard: !!source && !source.closest('[data-slot="card"]'),
      noCodeAnchor: !document.getElementById('step-mnist-code'),
      noCodeBrowser: step.querySelectorAll('[data-code-browser], [data-code-block="code-browser"]').length === 0,
      pageStepIds: [...document.querySelectorAll('#chapter-mnist [data-step]')].map((el) => el.id),
      replayCards: cards.map((c) => c.getAttribute('data-demo-card')),
      tabs: step.querySelectorAll('[data-source-tabs]').length,
      triggers: [...step.querySelectorAll('[data-source-tab]')].map((el) => el.textContent.trim()),
      sourceFile: !!step.querySelector('[data-source-code]'),
    }
  })
  check('mnist-source-placement', mPlacement.after && mPlacement.sourceInAfter && mPlacement.demoBeforeAfter && mPlacement.cardsBeforeAfter
    && mPlacement.sourceNotCard && mPlacement.noCodeAnchor && mPlacement.noCodeBrowser
    && mPlacement.pageStepIds.join() === 'step-mnist-history,step-mnist-replay'
    && mPlacement.replayCards.join() === 'curve-loss,curve-acc,readout'
    && mPlacement.tabs === 1 && mPlacement.triggers.join() === 'mlp.py,data.py' && mPlacement.sourceFile, mPlacement)
  await mReplay.locator('[data-source-tabs]').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-mnist-replay')
    const block = [...(step?.querySelectorAll('[data-code-block="source"]') ?? [])].find((el) => el.getClientRects().length > 0)
    return !!block && block.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length > 0
  }, undefined, { timeout: 15000 })
  /** 当前可见源码 tab 的快照：Tabs、CodeBlock 标题/复制/全文/高亮/行号/shiki/滚动，且不含任何说明/footer。 */
  const sourceState = () => mReplay.evaluate((step) => {
    const blocks = [...step.querySelectorAll('[data-code-block="source"]')]
    const visible = blocks.filter((el) => el.getClientRects().length > 0)
    const block = visible[0] ?? null
    const pre = block?.querySelector('[data-slot="code-block-content"]')
    const code = block?.querySelector('[data-slot="code-block-code"]')
    const lines = [...(block?.querySelectorAll('[data-slot="code-block-line"]') ?? [])]
    const marked = lines.filter((el) => el.hasAttribute('data-highlighted'))
    const triggers = [...step.querySelectorAll('[data-source-tab]')]
    return {
      tabs: step.querySelectorAll('[data-source-tabs]').length,
      triggers: triggers.map((el) => ({
        file: el.getAttribute('data-source-tab'),
        text: el.textContent.trim(),
        visible: el.getClientRects().length > 0,
        selected: el.getAttribute('aria-selected') === 'true' || el.hasAttribute('data-active'),
      })),
      blocks: blocks.length,
      visibleBlocks: visible.length,
      after: !!block?.closest('[data-step-after]'),
      card: !!block?.closest('[data-slot="card"]'),
      file: block?.getAttribute('data-code-file') ?? null,
      title: block?.querySelector('[data-slot="code-block-title"]')?.textContent.trim() ?? null,
      copy: block?.querySelector('[data-slot="code-block-copy-button"]')?.getAttribute('aria-label') ?? null,
      copyCount: block?.querySelectorAll('[data-slot="code-block-copy-button"]').length ?? 0,
      footer: block?.querySelector('[data-slot="code-block-footer"]')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      text: code?.textContent ?? '',
      lineCount: lines.length,
      marked: marked.length,
      markedIndexes: lines.map((el, i) => (el.hasAttribute('data-highlighted') ? i : -1)).filter((i) => i >= 0),
      markedText: marked.map((el) => el.textContent.trim()),
      shiki: block?.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length ?? 0,
      numbered: pre?.hasAttribute('data-numbered') ?? false,
      counterReset: pre?.style.counterReset ?? null,
      scrollable: !!pre && pre.scrollHeight > pre.clientHeight + 1,
      scrollTop: Math.round(pre?.scrollTop ?? 0),
      trees: step.querySelectorAll('[data-file-tree], [data-folder-path]').length,
      collapses: step.querySelectorAll('[data-slot="collapsible-trigger"]').length,
    }
  })
  const sMlp = await sourceState()
  check('mnist-source-mlp', sMlp.tabs === 1 && sMlp.visibleBlocks === 1 && sMlp.after && !sMlp.card
    && sMlp.triggers.length === 2 && sMlp.triggers.every((t) => t.visible)
    && sMlp.triggers.map((t) => `${t.file}:${t.selected}`).join() === 'mlp.py:true,data.py:false'
    && sMlp.file === 'mlp.py' && sMlp.title === 'mlp.py'
    && sMlp.copy === 'Copy' && sMlp.copyCount === 1 && sMlp.footer === null
    && sMlp.lineCount === 118 && sMlp.marked === 8 && sMlp.markedIndexes.join() === '110,111,112,113,114,115,116,117'
    && sMlp.markedText[0].startsWith('def train_step(p, x, t, lr):')
    && ['def forward(', 'def loss(', 'def backward(', 'def update(', 'def train_step('].every((text) => sMlp.text.includes(text))
    && sMlp.text.includes('E = loss(cache.a[-1], t)') && sMlp.text.includes('g = backward(p, cache, t, dSigmoid)')
    && sMlp.shiki > 0 && sMlp.numbered && sMlp.counterReset === 'line 0'
    && sMlp.scrollable && sMlp.trees === 0 && sMlp.collapses === 0,
    { ...sMlp, text: sMlp.text.slice(0, 100) })
  // 切到 data.py：tab/标题/复制按钮/内容/高亮随 tab 变；data.py 本地读取、离线，不含 train_step。
  await mReplay.locator('[data-source-tab="data.py"]').click()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-mnist-replay')
    const block = [...(step?.querySelectorAll('[data-code-block="source"]') ?? [])].find((el) => el.getClientRects().length > 0)
    return !!block && block.getAttribute('data-code-file') === 'data.py'
      && block.querySelector('[data-slot="code-block-title"]')?.textContent.trim() === 'data.py'
      && block.querySelector('[data-slot="code-block-code"]')?.textContent.includes('def load_mnist(')
      && block.querySelector('[data-slot="code-block-content"]')?.scrollTop === 0
      && block.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length > 0
  }, undefined, { timeout: 15000 })
  const sData = await sourceState()
  check('mnist-source-data-switch', sData.visibleBlocks === 1 && sData.after && !sData.card
    && sData.triggers.map((t) => `${t.file}:${t.selected}`).join() === 'mlp.py:false,data.py:true'
    && sData.file === 'data.py' && sData.title === 'data.py'
    && sData.copy === 'Copy' && sData.copyCount === 1 && sData.footer === null
    && sData.lineCount === 82 && sData.marked === 0 && sData.markedIndexes.length === 0
    && sData.text.includes('def load_mnist(') && sData.text.includes('def read_idx(') && sData.text.includes('def one_hot(')
    && !sData.text.includes('def train_step(') && sData.shiki > 0 && sData.numbered && sData.counterReset === 'line 0'
    && sData.scrollTop === 0 && sData.trees === 0 && sData.collapses === 0,
    { ...sData, text: sData.text.slice(0, 140) })
  // data.py 改为本地读取：源码不含联网/下载/MD5 代码与来源地址常量；含本地数据目录与读取函数。
  check('mnist-data-offline', sData.file === 'data.py' && sData.title === 'data.py' && sData.lineCount === 82
    && sData.copy === 'Copy' && sData.footer === null
    && ['DATA_DIR', 'read_idx', 'load_mnist', 'one_hot', 'data/', 'FileNotFoundError'].every((text) => sData.text.includes(text))
    && !['urllib', 'http', 'download', 'urlopen', 'MIRROR', 'SOURCE', 'ossci', 'hashlib', 'md5'].some((text) => sData.text.includes(text)),
    { file: sData.file, lines: sData.lineCount, text: sData.text.slice(0, 180) })
  // 切回 mlp.py：8 行高亮与 shiki 重新着色；复制按钮仍在。
  await mReplay.locator('[data-source-tab="mlp.py"]').click()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-mnist-replay')
    const block = [...(step?.querySelectorAll('[data-code-block="source"]') ?? [])].find((el) => el.getClientRects().length > 0)
    const marked = [...(block?.querySelectorAll('[data-line]') ?? [])].filter((el) => el.hasAttribute('data-highlighted')).length
    return !!block && block.getAttribute('data-code-file') === 'mlp.py' && marked === 8
      && block.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length > 0
  }, undefined, { timeout: 15000 })
  const sBack = await sourceState()
  check('mnist-source-back', sBack.file === 'mlp.py' && sBack.title === 'mlp.py' && sBack.marked === 8
    && sBack.markedIndexes.join() === '110,111,112,113,114,115,116,117'
    && sBack.copy === 'Copy' && sBack.footer === null && sBack.shiki > 0
    && sBack.triggers.map((t) => `${t.file}:${t.selected}`).join() === 'mlp.py:true,data.py:false'
    && sBack.trees === 0 && sBack.collapses === 0, { file: sBack.file, marked: sBack.marked, text: sBack.text.slice(0, 60) })
  // 代码配色：shadcn/ui 官方 Code Block 原版 shiki github-light / github-dark（不再使用页面主题 token）。
  // 期望色值来自 shiki/themes/github-*.mjs：
  //   github-light: keyword #D73A49, function #6F42C1, string #032F62, number #005CC5, comment #6A737D, plain #24292E
  //   github-dark : keyword #F97583, function #B392F0, string #9ECBFF, number #79B8FF, comment #6A737D, plain #E1E4E8
  const highlightPalette = {
    light: { keyword: '#D73A49', fn: '#6F42C1', string: '#032F62', number: '#005CC5', comment: '#6A737D', plain: '#24292E' },
    dark: { keyword: '#F97583', fn: '#B392F0', string: '#9ECBFF', number: '#79B8FF', comment: '#6A737D', plain: '#E1E4E8' },
  }
  const setDarkTheme = async (want) => {
    const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    if (isDark === want) return
    await page.locator('[data-theme-toggle]').click()
    await page.waitForFunction((expected) => document.documentElement.classList.contains('dark') === expected, want)
    await page.waitForTimeout(160)
  }
  /** 在当前激活的源码块里按 token 文本找实际 computed color（统一成 #RRGGBB）。 */
  const paletteState = () => mReplay.evaluate((step) => {
    const block = [...step.querySelectorAll('[data-code-block="source"]')].find((el) => el.getClientRects().length > 0)
    const spans = [...(block?.querySelectorAll('[data-slot="code-block-line"] span[style]') ?? [])]
    const norm = (el) => el.textContent.replace(/\s+/g, ' ').trim()
    const hex = (el) => {
      if (!el) return null
      const m = getComputedStyle(el).color.match(/[\d.]+/g)
      return m ? '#' + m.slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('').toUpperCase() : null
    }
    const pick = (pred) => {
      const el = spans.find(pred)
      return { color: hex(el), text: el ? norm(el).slice(0, 60) : null }
    }
    const styles = spans.map((s) => s.getAttribute('style') ?? '')
    const hl = block?.querySelector('[data-slot="code-block-line"][data-highlighted]')
    return {
      file: block?.getAttribute('data-code-file') ?? null,
      dark: document.documentElement.classList.contains('dark'),
      keyword: pick((s) => norm(s) === 'def').color,
      keywordReturn: pick((s) => norm(s) === 'return').color,
      keywordImport: pick((s) => norm(s) === 'import').color,
      fn: pick((s) => norm(s) === 'train_step' || norm(s) === 'read_idx').color,
      fn2: pick((s) => norm(s) === 'sigmoid' || norm(s) === 'load_mnist').color,
      string: pick((s) => norm(s).includes('train-labels-idx1-ubyte.gz')).color,
      docstring: pick((s) => norm(s).includes('MNIST：从本地 data/')).color,
      number: pick((s) => norm(s) === '0.5' || norm(s) === '08' || norm(s) === '1.0').color,
      comment: pick((s) => norm(s).includes('先占位') || norm(s).includes('本地数据文件')).color,
      identifier: pick((s) => norm(s) === 'cache' || norm(s) === 'data').color,
      tokenStyles: {
        count: spans.length,
        withVars: styles.filter((s) => s.includes('var(')).length,
        lightVars: styles.filter((s) => s.includes('--shiki-light')).length,
        darkVars: styles.filter((s) => s.includes('--shiki-dark')).length,
        vars: [...new Set(styles.flatMap((s) => [...s.matchAll(/(--[a-z-]+)\s*:/g)].map((m) => m[1])))].sort(),
      },
      hlClass: hl?.className ?? '',
      hlText: hl?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) ?? '',
    }
  })
  const paletteOk = (p, mode, kind) => {
    const c = highlightPalette[mode]
    if (!p || p.dark !== (mode === 'dark')) return false
    if (p.keyword !== c.keyword || p.keywordReturn !== c.keyword || p.fn !== c.fn || p.fn2 !== c.fn
      || p.number !== c.number || p.comment !== c.comment || p.identifier !== c.plain) return false
    if (p.tokenStyles.withVars !== 0 || p.tokenStyles.vars.join() !== '--shiki-dark,--shiki-light'
      || p.tokenStyles.lightVars !== p.tokenStyles.count || p.tokenStyles.darkVars !== p.tokenStyles.count) return false
    // 可区分性：函数名 ≠ 关键字，数字 ≠ 关键字/函数名，注释 ≠ 普通标识符。
    if ([p.fn === p.keyword, p.number === p.keyword, p.fn === p.number, p.comment === p.plain, p.identifier === p.comment].some(Boolean)) return false
    if (kind === 'data') {
      if (p.keywordImport !== c.keyword || p.string !== c.string || p.docstring !== c.string) return false
      // 字符串 ≠ 关键字/函数名/数字/注释/标识符；docstring 与普通字符串同色（github 原版行为）。
      if ([p.string === p.keyword, p.string === p.fn, p.string === p.number, p.string === p.comment, p.string === p.identifier].some(Boolean)) return false
    }
    return true
  }
  await setDarkTheme(true)
  const mlpDark = await paletteState()
  await setDarkTheme(false)
  const mlpLight = await paletteState()
  await setDarkTheme(true)
  await mReplay.locator('[data-source-tab="data.py"]').click()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-mnist-replay')
    const block = [...(step?.querySelectorAll('[data-code-block="source"]') ?? [])].find((el) => el.getClientRects().length > 0)
    return !!block && block.getAttribute('data-code-file') === 'data.py'
      && block.querySelector('[data-slot="code-block-title"]')?.textContent.trim() === 'data.py'
      && block.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length > 0
  }, undefined, { timeout: 15000 })
  const dataDark = await paletteState()
  await setDarkTheme(false)
  const dataLight = await paletteState()
  await setDarkTheme(true)
  await mReplay.locator('[data-source-tab="mlp.py"]').click()
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-mnist-replay')
    const block = [...(step?.querySelectorAll('[data-code-block="source"]') ?? [])].find((el) => el.getClientRects().length > 0)
    const marked = [...(block?.querySelectorAll('[data-line]') ?? [])].filter((el) => el.hasAttribute('data-highlighted')).length
    return !!block && block.getAttribute('data-code-file') === 'mlp.py' && marked === 8
      && block.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length > 0
  }, undefined, { timeout: 15000 })
  const builtPath = fileURLToPath(page.url().split('#')[0])
  const builtHtml = readFileSync(builtPath, 'utf8')
  const codeThemePath = fileURLToPath(new URL('../src/lib/code-theme.ts', import.meta.url))
  check('code-highlight-palette',
    paletteOk(mlpDark, 'dark', 'mlp') && paletteOk(mlpLight, 'light', 'mlp')
    && paletteOk(dataDark, 'dark', 'data') && paletteOk(dataLight, 'light', 'data')
    && mlpDark.file === 'mlp.py' && dataDark.file === 'data.py'
    && mlpDark.hlClass.includes('bg-pos/15') && mlpDark.hlText.startsWith('def train_step')
    && !builtHtml.includes('lesson-code-light') && !builtHtml.includes('lesson-code-dark')
    && !existsSync(codeThemePath),
    { mlpDark, mlpLight, dataDark, dataLight, built: { oldThemeNames: builtHtml.includes('lesson-code-light') || builtHtml.includes('lesson-code-dark'), codeThemeExists: existsSync(codeThemePath) } })
  // 页面/回放步骤清理：不再有「读懂代码」「源码浏览器」、旧 8 行面板/步进/速度/下一快照/行读数/1000 条记录/12 张快照等文案。
  const mClean = await page.evaluate(() => {
    const step = document.getElementById('step-mnist-replay')
    const text = step?.textContent.replace(/\s+/g, ' ') ?? ''
    const body = document.body.textContent.replace(/\s+/g, ' ')
    const forbidden = ['回放步', '回放位置', '1000 条记录', '12 张权重快照', '下一快照', '步进', '速度', '行 0 / 8',
      '读懂代码', '源码浏览器', '回放面板里的 8 行', '在 mlp.py 与 data.py 之间切换', '高亮的是回放演示的 8 行',
      'File Tree', 'src/', 'scripts/', '⊙', '重放']
    return {
      hits: forbidden.filter((t) => text.includes(t)),
      globalHits: ['读懂代码', '源码浏览器'].filter((t) => body.includes(t)),
      codeAnchor: !!document.getElementById('step-mnist-code'),
      weightsCard: step?.querySelectorAll('[data-demo-card="weights"]').length ?? -1,
      titles: [...(step?.querySelectorAll('[data-testid="step-title"]') ?? [])].map((el) => el.textContent),
      headerText: step?.querySelector('[data-slot="card-header"]')?.textContent ?? '',
    }
  })
  check('mnist-copy-clean', mClean.hits.length === 0 && mClean.globalHits.length === 0 && !mClean.codeAnchor
    && mClean.weightsCard === 0 && mClean.titles.join() === '回放一次训练', mClean)
  await page.screenshot({ path: path.join(out, '09-mnist.png') })
  // 快照滑块行：右侧读数在任何宽度都单行（「100 / 100」最长），空间不足时先压缩滑块；1440/900/768 先测，390 在移动端补测。
  const sliderReadoutSamples = []
  const sliderReadout = () => mReplay.evaluate((step) => {
    const row = step.querySelector('[data-mnist-slider]')
    const readout = row?.querySelector('[data-slider-readout]')
    const slider = row?.querySelector('[data-slot="slider"]')
    const status = step.querySelector('[data-demo-controls]')
    const root = step.querySelector('[data-mnist-index]')
    if (!row || !readout || !slider) return null
    const rect = readout.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    const style = getComputedStyle(readout)
    const lineHeight = parseFloat(style.lineHeight)
    return {
      text: readout.textContent.replace(/\s+/g, ' ').trim(),
      index: root?.getAttribute('data-mnist-index') ?? null,
      lines: readout.getClientRects().length,
      height: +rect.height.toFixed(1),
      lineHeight: Number.isFinite(lineHeight) ? lineHeight : +rect.height.toFixed(1),
      whiteSpace: style.whiteSpace,
      scrollOverflow: readout.scrollWidth - readout.clientWidth,
      rowOverflow: row.scrollWidth - row.clientWidth,
      rowRight: +rowRect.right.toFixed(1),
      sliderWidth: +slider.getBoundingClientRect().width.toFixed(1),
      statusOverflow: status ? status.scrollWidth - status.clientWidth : 0,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      viewportWidth: innerWidth,
    }
  })
  const collectSliderReadout = async (label) => {
    await mReplay.locator('[data-mnist-slider]').scrollIntoViewIfNeeded()
    const sample = await sliderReadout()
    sliderReadoutSamples.push({ label, ...sample })
    return sample
  }
  for (const width of [1440, 900, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(200)
    await collectSliderReadout(`${width}:start`)
  }
  await mSeek(99)
  for (const width of [1440, 900, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(200)
    await collectSliderReadout(`${width}:end`)
  }
  await mReplay.getByRole('button', { name: '重置' }).click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-index') === '0')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(200)

  // 演示区所有按钮都走 shadcn Button 原生变体：普通按钮是 outline / 选中或进行中用 default；
  // 小框卡片头部的最大化按钮用原生 ghost + icon-sm，除此之外不再有 ghost 或自定义边框/底色。
  // 代码面板内部是官方 Code Block 自带的复制按钮（ghost + icon-xs）；权重图的 HoverCard 触发区是原生 button；
  // 两者都在各自断言里核对，不计入演示控件变体检查。
  const demoSteps = ['step-neuron-andor', 'step-perceptron-rule', 'step-perceptron-book', 'step-hidden-repr', 'step-descent-lms', 'step-backprop-bp', 'step-mnist-replay']
  const demoButtons = await page.evaluate((ids) => ids.flatMap((id) => [...document.querySelectorAll(`#${id} button`)]
    .filter((b) => !b.closest('[data-slot="code-block"]') && !b.closest('[data-slot="tabs"]') && !b.hasAttribute('data-weight-zoom-trigger'))
    .map((b) => ({
    step: id,
    name: b.getAttribute('aria-label') || b.textContent.trim(),
    slot: b.getAttribute('data-slot'),
    variant: b.getAttribute('data-variant'),
    maximize: b.hasAttribute('data-card-maximize'),
  }))), demoSteps)
  check('demo-buttons-native-variants', demoSteps.every((id) => demoButtons.some((b) => b.step === id))
    && demoButtons.every((b) => b.slot === 'button'
      && (b.variant === 'outline' || b.variant === 'default' || (b.maximize && b.variant === 'ghost')))
    && demoButtons.filter((b) => b.variant === 'ghost').every((b) => b.maximize),
    demoButtons.filter((b) => b.slot !== 'button' || !(b.variant === 'outline' || b.variant === 'default' || (b.maximize && b.variant === 'ghost')) || (b.variant === 'ghost' && !b.maximize)))

  // ---------- 页底、锚点、历史 ----------
  await scrollMainToBottom()
  await page.waitForFunction(() => document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip') === '6')
  const summaryBottom = await page.evaluate(() => {
    const header = document.querySelector('[data-page-header]')
    const chapter = document.querySelector('#chapter-summary')
    const chip = document.querySelector('[data-scene-chip][data-active="true"]')
    const stepEl = document.querySelector('[data-breadcrumb-step]')
    return {
      activeChip: chip?.getAttribute('data-scene-chip') ?? null,
      ariaCurrent: chip?.getAttribute('aria-current') ?? null,
      progress: document.querySelector('[data-reading-progress]')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      chapter: document.querySelector('[data-breadcrumb-chapter]')?.textContent.trim() ?? null,
      step: stepEl?.textContent.trim() ?? null,
      current: stepEl?.getAttribute('aria-current') ?? null,
      separators: header?.querySelectorAll('[data-slot="breadcrumb-separator"]').length ?? -1,
      activeStepLinks: document.querySelectorAll('[data-slot="sidebar-menu-sub-button"][data-active="true"]').length,
      legacy: ['step-summary-parts', 'step-summary-open', 'step-summary-next'].filter((id) => document.getElementById(id)).length,
      sectionScene: chapter?.getAttribute('data-scene') ?? null,
      sectionStep: chapter?.getAttribute('data-step') ?? null,
      stepsInside: chapter?.querySelectorAll('[data-step]').length ?? -1,
    }
  })
  // 滚到底：active 落到第 7 节（小结没有步骤子按钮），页头显示「第 7 / 7 节」、面包屑只有「小结」、无分隔符。
  check('bottom-reaches-last-step', summaryBottom.activeChip === '6' && summaryBottom.ariaCurrent === 'page'
    && summaryBottom.progress === '第 7 / 7 节'
    && summaryBottom.chapter === '小结' && summaryBottom.step === '小结' && summaryBottom.current === 'page'
    && summaryBottom.separators === 0 && summaryBottom.activeStepLinks === 0 && summaryBottom.legacy === 0
    && summaryBottom.sectionScene === '6' && summaryBottom.sectionStep === '0' && summaryBottom.stepsInside === 0, summaryBottom)
  // 页脚：官方 Separator + 英文署名 + 官方 Badge（默认变体配色，不加主题色）；无外链、随正文滚动、不固定。
  // 间距：小结末段 → 页脚 40–56px；页脚 → 滚动区底 16–24px（1440 与 390 都核对）。
  const footerState = () => page.evaluate(() => {
    const el = document.querySelector('[data-page-footer]')
    const scroller = document.querySelector('[data-main-scroll] [data-slot="scroll-area-viewport"]')
    const summary = document.querySelector('#chapter-summary')
    const sr = scroller?.getBoundingClientRect()
    const r = el?.getBoundingClientRect()
    const summaryRect = summary?.getBoundingClientRect()
    const cs = el ? getComputedStyle(el) : null
    const sep = el?.querySelector('[data-slot="separator"]')
    const sepRect = sep?.getBoundingClientRect()
    const badge = el?.querySelector('[data-slot="badge"]')
    const badgeRect = badge?.getBoundingClientRect()
    const badgeStyle = badge ? getComputedStyle(badge) : null
    // 用探针解析当前主题的 --primary / --primary-foreground，与 Badge 默认变体的实际颜色比较（不加主题色覆盖）。
    const probe = (css, prop) => {
      const el = document.createElement('span')
      el.style.cssText = `position:absolute;visibility:hidden;${css}`
      document.body.appendChild(el)
      const value = getComputedStyle(el)[prop]
      el.remove()
      return value
    }
    const primaryColor = probe('background-color:var(--primary)', 'backgroundColor')
    const primaryForegroundColor = probe('color:var(--primary-foreground)', 'color')
    return {
      exists: !!el,
      text: el?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      inScroller: !!el && !!scroller && scroller.contains(el),
      afterSummary: !!el && !!summary && (summary.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      lastInColumn: el?.parentElement?.lastElementChild === el,
      position: cs?.position ?? null,
      borderTopWidth: cs ? parseFloat(cs.borderTopWidth) : -1,
      links: el?.querySelectorAll('a[href]').length ?? -1,
      visible: !!r && !!sr && r.height > 0 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1,
      insideViewportX: !!r && r.left >= -1 && r.right <= innerWidth + 1,
      overflowX: el ? el.scrollWidth > el.clientWidth + 1 : true,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      gapAbove: r && summaryRect ? Math.round(r.top - summaryRect.bottom) : null,
      gapBelow: r && sr ? Math.round(sr.bottom - r.bottom) : null,
      scrollTop: Math.round(scroller?.scrollTop ?? -1),
      maxScroll: Math.round((scroller?.scrollHeight ?? 0) - (scroller?.clientHeight ?? 0)),
      footerWidth: r ? Math.round(r.width) : null,
      separator: sep ? {
        count: el.querySelectorAll('[data-slot="separator"]').length,
        hook: sep.hasAttribute('data-page-footer-separator'),
        orientation: sep.getAttribute('data-orientation') ?? sep.getAttribute('aria-orientation') ?? '',
        width: Math.round(sepRect.width),
        height: Math.round(sepRect.height),
        withinFooter: !!sepRect && !!r && sepRect.left >= r.left - 1 && sepRect.right <= r.right + 1 && sepRect.top >= r.top - 1,
        visible: !!sepRect && sepRect.width > 0 && sepRect.height > 0,
      } : null,
      badgeCount: el?.querySelectorAll('[data-slot="badge"]').length ?? -1,
      badge: badge ? {
        slot: badge.getAttribute('data-slot'),
        variant: badge.getAttribute('data-variant') ?? null,
        modelHook: badge.hasAttribute('data-footer-model'),
        text: badge.textContent.replace(/\s+/g, ' ').trim(),
        color: badgeStyle?.color ?? null,
        primaryForegroundColor,
        backgroundColor: badgeStyle?.backgroundColor ?? null,
        primaryColor,
        borderTopWidth: badgeStyle ? parseFloat(badgeStyle.borderTopWidth) : -1,
        classes: badge.getAttribute('class') ?? '',
        visible: !!badgeRect && badgeRect.width > 0 && badgeRect.height > 0 && !!r && badgeRect.left >= r.left - 1 && badgeRect.right <= r.right + 1,
      } : null,
    }
  })
  const footerOk = (m) => m.exists && m.text === 'Designed by SeanX & Implemented by DeepSeek-V4.1-Flash-1214'
    && m.inScroller && m.afterSummary && m.lastInColumn && m.position !== 'fixed' && m.position !== 'sticky'
    && m.borderTopWidth === 0 && m.links === 0 && m.visible && m.insideViewportX && !m.overflowX && !m.docOverflow
    && m.separator && m.separator.count === 1 && m.separator.hook && m.separator.orientation === 'horizontal'
    && m.separator.visible && m.separator.withinFooter && m.separator.width >= 100
    && m.footerWidth !== null && Math.abs(m.separator.width - m.footerWidth) <= 2
    && m.badgeCount === 1 && m.badge && m.badge.slot === 'badge' && m.badge.variant === 'default' && m.badge.modelHook
    && m.badge.text === 'DeepSeek-V4.1-Flash-1214' && m.badge.visible
    // 官方 Badge 默认变体配色：底色取 --primary、文字取 --primary-foreground；不加任何主题强调色覆盖（蓝/橘/青绿）。
    && m.badge.color === m.badge.primaryForegroundColor
    && m.badge.backgroundColor === m.badge.primaryColor
    && m.badge.borderTopWidth > 0
    && m.badge.classes.includes('bg-primary') && m.badge.classes.includes('text-primary-foreground')
    && !/(?:^|\s)(?:border|bg|text)-neg(?:\/|\s|$)/.test(m.badge.classes)
    && !/(?:^|\s)text-(?:pos|target|highlight)(?:\/|\s|$)/.test(m.badge.classes)
    && m.gapAbove >= 40 && m.gapAbove <= 56 && m.gapBelow >= 16 && m.gapBelow <= 24
  const footerAtBottom = await footerState()
  check('page-footer', footerOk(footerAtBottom) && footerAtBottom.scrollTop >= footerAtBottom.maxScroll - 2, footerAtBottom)
  // 不是固定在视口：滚到顶部时页脚在视口之外；再滚回底部，供后面的小结导航断言继续用。
  await page.evaluate(() => { document.querySelector('[data-main-scroll] [data-slot="scroll-area-viewport"]').scrollTop = 0 })
  await page.waitForTimeout(300)
  const footerAtTop = await page.evaluate(() => {
    const el = document.querySelector('[data-page-footer]')
    const scroller = document.querySelector('[data-main-scroll] [data-slot="scroll-area-viewport"]')
    const r = el?.getBoundingClientRect()
    const sr = scroller?.getBoundingClientRect()
    return {
      top: r ? Math.round(r.top) : null,
      bottom: r ? Math.round(r.bottom) : null,
      scrollerBottom: sr ? Math.round(sr.bottom) : null,
      scrollerTop: sr ? Math.round(sr.top) : null,
      offscreen: !!r && !!sr && r.top >= sr.bottom - 1,
    }
  })
  check('page-footer-scrolls-with-content', footerAtTop.offscreen, footerAtTop)
  await scrollMainToBottom()
  await page.waitForFunction(() => document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip') === '6')
  // 小结导航：点侧栏第 7 章 → hash #chapter-summary、焦点落在章节；直接带 hash 重新打开也能定位；
  // 面包屑（当前页「小结」）仍可点击并回到章节。
  await page.locator('[data-scene-chip="6"]').click()
  await page.waitForFunction(() => location.hash === '#chapter-summary' && document.activeElement?.id === 'chapter-summary')
  const summaryNav = await page.evaluate(() => ({
    hash: location.hash,
    activeChip: document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip') ?? null,
    progress: document.querySelector('[data-reading-progress]')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
    chapter: document.querySelector('[data-breadcrumb-chapter]')?.textContent.trim() ?? null,
    chapterHref: document.querySelector('[data-breadcrumb-chapter]')?.getAttribute('href') ?? null,
    focus: document.activeElement?.id ?? null,
  }))
  await page.reload()
  await page.waitForFunction(() => document.activeElement?.id === 'chapter-summary'
    && document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip') === '6')
  await page.locator('[data-breadcrumb-chapter]').click()
  await page.waitForFunction(() => location.hash === '#chapter-summary' && document.activeElement?.id === 'chapter-summary')
  await page.waitForTimeout(300)
  const summaryReload = await page.evaluate(() => ({
    hash: location.hash,
    activeChip: document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip') ?? null,
    progress: document.querySelector('[data-reading-progress]')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
    chapter: document.querySelector('[data-breadcrumb-chapter]')?.textContent.trim() ?? null,
    focus: document.activeElement?.id ?? null,
    // 小结在页面最底部，滚到它时会被页底夹住、对不齐视口顶部；只要整节落在滚动视口内即算定位到。
    inView: (() => {
      const el = document.querySelector('#chapter-summary')
      const r = el?.getBoundingClientRect()
      const sc = document.querySelector('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect()
      return !!r && !!sc && r.top >= sc.top - 2 && r.bottom <= sc.bottom + 2
    })(),
  }))
  check('summary-navigation', summaryNav.hash === '#chapter-summary' && summaryNav.activeChip === '6'
    && summaryNav.progress === '第 7 / 7 节' && summaryNav.chapter === '小结'
    && summaryNav.chapterHref === '#chapter-summary' && summaryNav.focus === 'chapter-summary'
    && summaryReload.hash === '#chapter-summary' && summaryReload.activeChip === '6'
    && summaryReload.progress === '第 7 / 7 节' && summaryReload.chapter === '小结'
    && summaryReload.focus === 'chapter-summary' && summaryReload.inView,
    { click: summaryNav, reload: summaryReload })
  // 锚点导航：展开目录后点步骤链接（下标 0 是 mcculloch，1 是 andor）。
  await setSidebar(true)
  // 章节现在是官方式折叠、允许多开：点第 1 章只跳回本章（章节行变 active、不切换展开状态），
  // 步骤列表的展开由行尾箭头负责：若该章步骤列表是收起的，先点行尾箭头展开，再点可见的步骤链接；
  // 不用固定等待，滚动距离和帧率都会影响时序。
  await page.locator('[data-scene-chip]').first().click()
  await page.waitForFunction(() => {
    const activeChip = document.querySelector('[data-slot="sidebar-menu-button"][data-active="true"]')
    return activeChip?.getAttribute('data-scene-chip') === '0'
  })
  const firstChapterAction = page.locator('[data-scene-action="0"]')
  if (await firstChapterAction.getAttribute('aria-expanded') !== 'true') await firstChapterAction.click()
  await page.waitForFunction(() => document.querySelector('[data-scene-action="0"]')?.getAttribute('aria-expanded') === 'true'
    && [...document.querySelectorAll('[data-slot="sidebar-menu-sub-button"]')].filter((s) => s.getClientRects().length > 0).length >= 2)
  const stepNav = page.locator('[data-slot="sidebar-menu-sub-button"]')
  await page.locator('[data-slot="sidebar-menu-sub-button"]:visible').first().click()
  await page.waitForFunction(() => location.hash === '#step-neuron-mcculloch' && document.activeElement?.id === 'step-neuron-mcculloch')
  check('anchor-navigation-focus', await page.locator('#step-neuron-mcculloch').evaluate(el => document.activeElement === el))
  await stepNav.nth(1).click()
  await page.waitForFunction(() => location.hash === '#step-neuron-andor')
  await page.goBack()
  await page.waitForFunction(() => location.hash === '#step-neuron-mcculloch' && document.activeElement?.id === 'step-neuron-mcculloch')
  check('back-restores-anchor', await page.locator('#step-neuron-mcculloch').evaluate(el => document.activeElement === el))
  await page.reload()
  await page.waitForFunction(() => document.activeElement?.id === 'step-neuron-mcculloch')
  check('reload-restores-anchor', (await page.locator('#step-neuron-mcculloch').boundingBox()).y < 120)

  // ---------- 文字对比度：SVG 里的文字不能用表面色（--muted/--panel/--background/--secondary）当 fill ----------
  const surfaceFills = ['--muted', '--panel', '--background', '--secondary'].map((name) => palette[name].fill)
  const unreadableText = await page.evaluate((surface) => {
    const set = new Set(surface)
    return [...document.querySelectorAll('svg text')]
      .filter((el) => el.textContent.trim() && set.has(getComputedStyle(el).fill))
      .map((el) => ({ step: el.closest('[data-step]')?.id ?? null, text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24), fill: getComputedStyle(el).fill }))
  }, surfaceFills)
  check('svg-text-not-surface-color', unreadableText.length === 0, unreadableText)

  // ---------- 手机：覆盖式目录、无横向溢出 ----------
  await page.setViewportSize({ width: 390, height: 844 })
  // 等 React 切到移动端结构（官方 Sidebar 的固定抽屉）后再操作。
  await page.locator('[data-slot="sidebar"][data-mobile="true"]').waitFor({ state: 'attached' })
  await mobileTrigger.waitFor()
  await jump('step-neuron-andor')
  // 页面顶栏桌面/移动共用：窄屏按官方写法隐去章节，只留当前步骤，触发器仍在。
  const mobileHeader = await page.evaluate(() => {
    const chapterEl = document.querySelector('[data-breadcrumb-chapter]')
    const stepEl = document.querySelector('[data-breadcrumb-step]')
    return {
      visible: !!document.querySelector('[data-page-header]')?.getClientRects().length,
      chapterVisible: !!chapterEl && chapterEl.getClientRects().length > 0,
      step: stepEl?.textContent.trim(),
      current: stepEl?.getAttribute('aria-current'),
    }
  })
  check('mobile-header-breadcrumb', mobileHeader.visible && !mobileHeader.chapterVisible
    && mobileHeader.step === '逻辑与、逻辑或' && mobileHeader.current === 'page', mobileHeader)
  check('mobile-hides-resize-handle', !(await handle.isVisible()) && !(await handleLeft.isVisible()))
  const widths = await page.evaluate(() => ({ window: innerWidth, doc: document.documentElement.scrollWidth, main: document.querySelector('main').clientWidth, column: document.querySelector('.resizable-content-column').getBoundingClientRect().width }))
  check('mobile-no-horizontal-overflow', widths.doc <= widths.window + 1 && near(widths.column, widths.main, 1), widths)
  // 移动端目录是官方 Sidebar 的固定抽屉：正文列的触发器打开，抽屉带 dialog 语义。
  check('mobile-has-external-trigger', await mobileTrigger.isVisible())
  await mobileTrigger.click()
  await page.getByRole('dialog').waitFor()
  check('mobile-overlay-isolates-main', await page.locator('main').evaluate(el => el.inert))
  check('mobile-overlay-does-not-squeeze-content', await page.locator('main').evaluate(el => el.clientWidth) === widths.main)
  await page.screenshot({ path: path.join(out, '07-mobile-menu.png') })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('main')?.inert && document.activeElement?.hasAttribute('data-mobile-sidebar-trigger'))
  check('mobile-escape-focus', await mobileTrigger.evaluate(el => el === document.activeElement))
  check('mobile-escape-unlocks-main', await page.locator('main').evaluate(el => !el.inert))
  await mobileTrigger.click()
  await page.getByRole('dialog').locator('a[href="#step-neuron-andor"]').click()
  await page.waitForFunction(() => !document.querySelector('main').inert && document.activeElement?.id === 'step-neuron-andor')
  check('mobile-link-returns-focus', await page.locator('#step-neuron-andor').evaluate(el => document.activeElement === el))
  await demo.scrollIntoViewIfNeeded()
  await demo.locator('.activation-panel svg.function-plot').waitFor()
  const mobilePanel = await demo.locator('.activation-panel').boundingBox()
  check('mobile-function-panel-in-viewport', mobilePanel.x >= 0 && mobilePanel.x + mobilePanel.width <= 391, mobilePanel)
  await page.screenshot({ path: path.join(out, '08-mobile.png') })
  // 回放步骤窄屏：一次前向在 390 宽内完整显示；源码 Tabs 在演示下方，标签在代码块上方，长代码在代码区内部滚动，页面无横向溢出。
  await jump('step-mnist-replay')
  // 390 窄屏的滑块读数：初始与末尾（100 / 100）都单行；滑块仍可键盘拖动。
  await mReplay.locator('[data-mnist-slider]').scrollIntoViewIfNeeded()
  await collectSliderReadout('390:start')
  await mSeek(99)
  await collectSliderReadout('390:end')
  await mReplay.getByRole('button', { name: '重置' }).click()
  await page.waitForFunction(() => document.querySelector('#step-mnist-replay [data-mnist-index]')?.getAttribute('data-mnist-index') === '0')
  check('mnist-slider-readout-single-line', sliderReadoutSamples.length === 8
    && sliderReadoutSamples.every((s) => s && s.lines === 1 && s.height <= s.lineHeight + 2 && s.whiteSpace === 'nowrap'
      && s.scrollOverflow <= 1 && s.rowOverflow <= 2 && s.statusOverflow <= 2 && !s.docOverflow
      && s.sliderWidth >= 60 && s.rowRight <= s.viewportWidth + 2)
    && sliderReadoutSamples.filter((s) => s.label.endsWith(':start')).every((s) => s.index === '0' && s.text === '1 / 100')
    && sliderReadoutSamples.filter((s) => s.label.endsWith(':end')).every((s) => s.index === '99' && s.text === '100 / 100')
    && ['1440:start', '900:start', '768:start', '390:start', '1440:end', '900:end', '768:end', '390:end']
      .every((label) => sliderReadoutSamples.some((s) => s.label === label)),
    sliderReadoutSamples)
  await page.waitForFunction(() => {
    const step = document.querySelector('#step-mnist-replay')
    const block = [...(step?.querySelectorAll('[data-code-block="source"]') ?? [])].find((el) => el.getClientRects().length > 0)
    return !!block && block.querySelectorAll('[data-slot="code-block-line"] span[class*="shiki-light"]').length > 0
  }, undefined, { timeout: 15000 })
  await mReplay.locator('[data-source-tabs]').scrollIntoViewIfNeeded()
  const mobileSource = await page.evaluate(() => {
    const step = document.getElementById('step-mnist-replay')
    const list = step.querySelector('[data-slot="tabs-list"]')
    const block = [...step.querySelectorAll('[data-code-block="source"]')].find((el) => el.getClientRects().length > 0)
    const pre = block.querySelector('[data-slot="code-block-content"]')
    const network = step.querySelector('[data-network]')
    const weight = step.querySelector('[data-weight-figure] canvas')
    const l = list.getBoundingClientRect()
    const b = block.getBoundingClientRect()
    const p = pre.getBoundingClientRect()
    const n = network.getBoundingClientRect()
    const w = weight.getBoundingClientRect()
    return {
      tabs: step.querySelectorAll('[data-source-tabs]').length,
      listInViewport: l.left >= -1 && l.right <= innerWidth + 1,
      listAboveCode: b.top >= l.bottom - 2,
      codeInViewport: b.left >= -1 && b.right <= innerWidth + 1,
      preInside: p.left >= b.left - 1 && p.right <= b.right + 1,
      preScrollsY: pre.scrollHeight > pre.clientHeight + 1,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      triggersVisible: [...step.querySelectorAll('[data-source-tab]')].filter((el) => el.getClientRects().length > 0).length,
      trees: step.querySelectorAll('[data-file-tree], [data-folder-path]').length,
      title: block.querySelector('[data-slot="code-block-title"]')?.textContent.trim() ?? null,
      marked: [...block.querySelectorAll('[data-line]')].filter((el) => el.hasAttribute('data-highlighted')).length,
      networkInViewport: n.left >= -1 && n.right <= innerWidth + 1,
      weightInViewport: w.left >= -1 && w.right <= innerWidth + 1,
    }
  })
  await page.screenshot({ path: path.join(out, '10-mobile-code.png') })
  // 390 窄屏悬停第一层权重图：弹出层收在视口内、画布等比缩小；主画布仍 245×121。
  await mReplay.locator('[data-weight-zoom-trigger]').scrollIntoViewIfNeeded()
  await weightTrigger.hover()
  await waitZoomOpen()
  const mobileZoom = await page.evaluate(() => {
    const step = document.getElementById('step-mnist-replay')
    const popup = document.querySelector('[data-weight-zoom]')
    const canvas = popup?.querySelector('[data-weight-zoom-canvas]')
    const main = step?.querySelector('[data-weight-figure] canvas')
    const index = step?.querySelector('[data-mnist-index]')?.getAttribute('data-mnist-index') ?? null
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }
    }
    const pr = box(popup)
    const cr = box(canvas)
    return {
      open: !!popup && popup.getClientRects().length > 0,
      index,
      snapshot: popup?.getAttribute('data-weight-snapshot') ?? null,
      canvasSnapshot: canvas?.getAttribute('data-weight-snapshot') ?? null,
      attrW: canvas?.width ?? 0,
      attrH: canvas?.height ?? 0,
      popup: pr,
      canvasBox: cr,
      text: popup?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      popupInViewport: !!pr && pr.left >= -1 && pr.right <= innerWidth + 1 && pr.top >= -1 && pr.bottom <= innerHeight + 1,
      canvasInside: !!(pr && cr) && cr.left >= pr.left - 1 && cr.right <= pr.right + 1 && cr.top >= pr.top - 1 && cr.bottom <= pr.bottom + 1,
      canvasWidthOk: !!cr && cr.width <= innerWidth - 16 && cr.width > 160,
      mainW: main?.width ?? 0,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    }
  })
  await page.screenshot({ path: path.join(out, 'mnist-weight-hover-mobile.png') })
  await page.mouse.move(0, 0)
  await waitZoomClosed()
  check('mobile-source-fits', mobileSource.tabs === 1 && mobileSource.listInViewport && mobileSource.listAboveCode
    && mobileSource.codeInViewport && mobileSource.preInside && mobileSource.preScrollsY && !mobileSource.docOverflow
    && mobileSource.triggersVisible === 2 && mobileSource.trees === 0 && mobileSource.title === 'mlp.py' && mobileSource.marked === 8
    && mobileSource.networkInViewport && mobileSource.weightInViewport
    && mobileZoom.open && mobileZoom.popupInViewport && mobileZoom.canvasInside && mobileZoom.canvasWidthOk
    && !mobileZoom.docOverflow && mobileZoom.attrW === 490 && mobileZoom.attrH === 242
    && mobileZoom.snapshot === mobileZoom.index && mobileZoom.canvasSnapshot === mobileZoom.index
    && mobileZoom.mainW === 245 && mobileZoom.text.includes('第一层权重')
    && mobileZoom.text.includes(`快照 ${Number(mobileZoom.index) + 1} / 100`),
    { source: mobileSource, zoom: mobileZoom })
  // 390 页脚：滚到底核对间距、Separator 宽度、Badge 默认变体配色与溢出；与 1440 用同一套 footerOk。
  await scrollMainToBottom()
  await page.waitForFunction(() => document.querySelector('[data-scene-chip][data-active="true"]')?.getAttribute('data-scene-chip') === '6')
  const mobileFooter = await footerState()
  check('page-footer-mobile', footerOk(mobileFooter) && mobileFooter.scrollTop >= mobileFooter.maxScroll - 2, mobileFooter)
  // 移动端主题按钮在抽屉页脚：打开目录后切换，再关掉抽屉。
  await mobileTrigger.click()
  await page.getByRole('dialog').waitFor()
  // 移动端不显示 Tooltip（官方 hidden 条件含 isMobile）：抽屉里悬停章节行也不弹浮层。
  await page.getByRole('dialog').locator('[data-scene-chip="0"]').hover()
  await page.waitForTimeout(220)
  check('mobile-no-tooltip', (await visibleTooltips()).length === 0, await visibleTooltips())
  await page.getByRole('button', { name: '切换到浅色主题' }).click()
  check('light-theme-toggle', await page.evaluate(() => !document.documentElement.classList.contains('dark')))
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await jump('step-neuron-andor')
  await page.screenshot({ path: path.join(out, '09-light.png') })
  check('offline-no-external-requests', report.requests.length === 0, report.requests)
  // 最大化三维视图的绘图缓冲预算：用独立的硬件/DPR2 context（主回归带 --disable-gpu，会走软件降级）。
  // 硬件路径：DPR2 下 1168×1053 的 CSS 画布像素比自适应收敛到约 1.28，缓冲 ≤2.0MP（≤1600 单边）；
  // 若该环境仍只有软件 WebGL，则按设计降到 1×（缓冲 = CSS 面积，仍 ≤2.0MP），并核对软件检测一致。
  const budgetBrowser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist'] })
  try {
    const budgetContext = await budgetBrowser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
    const budgetPage = await budgetContext.newPage()
    const budgetErrors = []
    budgetPage.on('console', (message) => { if (message.type() === 'error') budgetErrors.push(`console: ${message.text()}`) })
    budgetPage.on('pageerror', (error) => budgetErrors.push(`pageerror: ${String(error)}`))
    await budgetPage.goto(url)
    await budgetPage.waitForFunction((n) => document.querySelectorAll('[data-step]').length === n, BLOCKS)
    // 正文宽度拉到最大（End → 1400；侧栏占位时由可用宽度自动收缩）。
    await budgetPage.getByRole('separator', { name: '调整正文宽度（右侧）' }).focus()
    await budgetPage.keyboard.press('End')
    await budgetPage.waitForFunction(() => (document.querySelector('.resizable-content-column')?.getBoundingClientRect().width ?? 0) >= 1100, undefined, { timeout: 5000 })
    // 第 1 节输入空间切三维，再把卡片最大化。
    await budgetPage.locator('#step-neuron-andor [data-demo-card="input-space"]').getByRole('button', { name: '三维', exact: true }).click()
    await budgetPage.waitForFunction(() => {
      const canvas = document.querySelector('#step-neuron-andor canvas[data-surface3d]')
      return !!canvas && canvas.width > 0 && canvas.height > 0
    }, undefined, { timeout: 8000 })
    await budgetPage.locator('#step-neuron-andor [data-card-maximize="input-space"]').click()
    await budgetPage.waitForFunction(() => {
      const card = document.querySelector('#step-neuron-andor [data-demo-card="input-space"]')
      const canvas = card?.querySelector('canvas[data-surface3d]')
      if (!card || !canvas || card.getAttribute('data-maximized') !== 'true') return false
      const r = canvas.getBoundingClientRect()
      const buffer = canvas.width * canvas.height
      return r.width > 800 && !!canvas.dataset.surfacePixelRatio && !!canvas.dataset.surfaceBufferPixels
        && Math.abs(Number(canvas.dataset.surfaceBufferPixels) - buffer) <= 2
    }, undefined, { timeout: 8000 })
    await budgetPage.waitForTimeout(250)
    const budget = await budgetPage.evaluate(() => {
      const card = document.querySelector('#step-neuron-andor [data-demo-card="input-space"]')
      const canvas = card?.querySelector('canvas[data-surface3d]')
      const r = canvas?.getBoundingClientRect()
      const probe = document.createElement('canvas')
      const gl = probe.getContext('webgl2') || probe.getContext('webgl')
      let renderer = ''
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) ?? '')
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      }
      return {
        dpr: devicePixelRatio,
        maximized: card?.getAttribute('data-maximized') === 'true',
        cssW: r ? Math.round(r.width) : 0,
        cssH: r ? Math.round(r.height) : 0,
        attrW: canvas?.width ?? 0,
        attrH: canvas?.height ?? 0,
        buffer: (canvas?.width ?? 0) * (canvas?.height ?? 0),
        bufferAttr: Number(canvas?.dataset.surfaceBufferPixels ?? NaN),
        ratio: canvas ? parseFloat(canvas.dataset.surfacePixelRatio ?? '') : null,
        ratioText: canvas?.dataset.surfacePixelRatio ?? null,
        software: canvas?.dataset.surfaceSoftware === 'true',
        renderer,
        canvases: document.querySelectorAll('#step-neuron-andor canvas[data-surface3d]').length,
        errors: [],
      }
    })
    budget.errors = budgetErrors
    const expectedSoftware = isSoftwareRenderer(budget.renderer)
    const ratioOk = budget.ratioText !== null && budget.ratio === Number(budget.ratioText)
      && (budget.software ? budget.ratio === 1 : budget.ratio > 1 && budget.ratio < 2)
    check('surface-3d-buffer-budget',
      budget.dpr === 2 && budget.maximized && budget.cssW > 800 && budget.canvases === 1
      && budget.buffer <= MAX_SURFACE_BUFFER_PIXELS && budget.buffer > 1_000_000
      && budget.buffer === budget.attrW * budget.attrH && budget.bufferAttr === budget.buffer
      && budget.attrW < budget.cssW * 2 && budget.attrH < budget.cssH * 2
      && budget.attrW <= MAX_SURFACE_BUFFER_SIDE && budget.attrH <= MAX_SURFACE_BUFFER_SIDE
      && budget.software === expectedSoftware && ratioOk && budget.errors.length === 0,
      { ...budget, expectedSoftware })
  } finally {
    await budgetBrowser.close()
  }
} catch (error) {
  report.errors.push(String(error?.stack ?? error))
} finally {
  await browser.close()
  report.ok = report.errors.length === 0
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.ok ? 0 : 1
}
