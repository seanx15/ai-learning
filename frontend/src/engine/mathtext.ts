/**
 * 画布上的数学文本：与页面里 KaTeX 渲染的公式保持一致的观感。
 *
 * 变量用 KaTeX_Math（斜体），数字、标点、大写希腊字母用 KaTeX_Main（正体），
 * 下标用 0.7 倍字号并下移，减号用 U+2212。写法是 LaTeX 的一个小子集：
 * 字母、数字、`_{…}`、`^{…}`、空格（间距）、`-` 和希腊字母命令（`\eta` 等）。
 *
 * 只在 canvas 里使用；HTML 里的公式仍由 KaTeX 渲染。
 */

/** 斜体变量的字体栈：首选 KaTeX_Math，回退到系统衬线斜体。 */
export const MATH_FONT = 'KaTeX_Math, "Times New Roman", serif'
/** 正体字符的字体栈：首选 KaTeX_Main，回退到系统衬线。 */
export const MAIN_FONT = 'KaTeX_Main, "Times New Roman", serif'

/** 预加载数学字体；加载完成后调用 onReady 重绘，避免首次绘制用到回退字体。 */
export function loadMathFonts(onReady: () => void): void {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined
  if (!fonts?.load) return
  const pending = [fonts.load('12px KaTeX_Math'), fonts.load('12px KaTeX_Main')]
  void Promise.allSettled(pending).then(onReady)
}

/** ASCII 字符 → Unicode 下标（数字、常用字母与等号）。 */
const SUBSCRIPT: Record<string, string> = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
  '=': '₌',
}
const UNSUBSCRIPT: Record<string, string> = Object.fromEntries(Object.entries(SUBSCRIPT).map(([ascii, uni]) => [uni, ascii]))

/** 标签排成纯文本：把 ASCII 字母数字转成 Unicode 下标（j₁ → ⱼ₁），已经是下标的字符保持不变。 */
export function unicodeSubscripts(label: string): string {
  return [...label].map((c) => SUBSCRIPT[c] ?? c).join('')
}

/** 标签排成 LaTeX 下标写法（j₁ → j_1），供 KaTeX 渲染带嵌套下标的记号。 */
export function texSubscripts(label: string): string {
  return [...label].map((c) => (UNSUBSCRIPT[c] ? `_${UNSUBSCRIPT[c]}` : c)).join('')
}

export interface MathRun {
  text: string
  /** 斜体变量 */
  italic: boolean
  /** 0 正常，-1 下标，1 上标 */
  script: -1 | 0 | 1
  /** 绘制前插入的间距，单位 em */
  gap: number
}

/** 把数学写法拆成绘制片段；SVG 里的公式文本也用它排版。 */
export function tokenize(src: string): MathRun[] {
  return tokenizeInto(src)
}

const LETTER = /[a-zA-Z]/
const DIGIT = /[0-9.]/
/**
 * 希腊字母的 LaTeX 命令。小写在数学里是斜体变量（KaTeX_Math），大写是正体（KaTeX_Main），
 * 与页面公式的排版一致。直接写希腊字母字符时按同样的规则处理。
 */
const GREEK_LOWER: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
}
const GREEK_UPPER: Record<string, string> = {
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
}
const GREEK_LOWER_CHARS = new Set(Object.values(GREEK_LOWER))
const isItalicLetter = (ch: string) => LETTER.test(ch) || GREEK_LOWER_CHARS.has(ch)
/** 关系符号两侧的间距，单位 em（与 KaTeX 的 thickmuskip 一致）。 */
const RELATION_GAP = 0.28

function tokenizeInto(src: string, script: -1 | 0 | 1 = 0): MathRun[] {
  const out: MathRun[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '_' || c === '^') {
      const next = c === '_' ? -1 : 1
      i++
      if (src[i] === '{') {
        const end = src.indexOf('}', i)
        out.push(...tokenizeInto(src.slice(i + 1, end === -1 ? src.length : end), next))
        i = end === -1 ? src.length : end + 1
      } else if (i < src.length) {
        out.push(...tokenizeInto(src[i], next))
        i++
      }
      continue
    }
    if (c === '\\') {
      // 希腊字母命令：\eta → η。命令后面的一个空格只是结束命令，不产生间距。
      const m = /^\\([a-zA-Z]+)/.exec(src.slice(i))
      const lower = m ? GREEK_LOWER[m[1]] : undefined
      const upper = m ? GREEK_UPPER[m[1]] : undefined
      if (m && (lower || upper)) {
        out.push({ text: (lower ?? upper)!, italic: !!lower, script, gap: 0 })
        i += m[0].length
        if (src[i] === ' ') i++
        continue
      }
    }
    if (c === '=') {
      // 等号是关系符号：两侧自动留间距，下标里也一样（a_{i=1}）。紧挨着它的空格不再重复计。
      out.push({ text: '=', italic: false, script, gap: RELATION_GAP })
      out.push({ text: '', italic: false, script, gap: RELATION_GAP })
      i++
      continue
    }
    if (c === ' ') {
      if (src[i - 1] === '=' || src[i + 1] === '=') {
        i++
        continue
      }
      // 关系符号两侧的间距
      out.push({ text: '', italic: false, script, gap: RELATION_GAP })
      i++
      continue
    }
    if (isItalicLetter(c)) {
      let j = i
      while (j < src.length && isItalicLetter(src[j])) j++
      out.push({ text: src.slice(i, j), italic: true, script, gap: 0 })
      i = j
      continue
    }
    if (DIGIT.test(c)) {
      let j = i
      while (j < src.length && DIGIT.test(src[j])) j++
      out.push({ text: src.slice(i, j), italic: false, script, gap: 0 })
      i = j
      continue
    }
    // 减号用数学减号，和公式里一致
    out.push({ text: c === '-' ? '−' : c, italic: false, script, gap: 0 })
    i++
  }
  return out
}

export type MathAlign = 'left' | 'center' | 'right'

interface Placed extends MathRun {
  size: number
  width: number
}

function place(ctx: CanvasRenderingContext2D, runs: MathRun[], size: number, weight: string): { parts: Placed[]; total: number } {
  const parts: Placed[] = []
  let total = 0
  // 间距记在无文字的片段上，要累加到后一个实际绘制的片段，否则等号两侧会贴在一起。
  let pending = 0
  for (const run of runs) {
    const s = run.script ? size * 0.7 : size
    // 间距按它所在片段的字号算：下标里的关系间距跟着下标字号缩小。
    pending += run.gap * s
    if (!run.text) continue
    ctx.font = `${weight ? `${weight} ` : ''}${s}px ${run.italic ? MATH_FONT : MAIN_FONT}`
    const width = ctx.measureText(run.text).width
    parts.push({ ...run, gap: pending / size, size: s, width })
    total += pending + width
    pending = 0
  }
  return { parts, total }
}

/** 量一段数学文本的宽度，不绘制。 */
export function measureMath(ctx: CanvasRenderingContext2D, src: string, size: number, weight = ''): number {
  return place(ctx, tokenize(src), size, weight).total
}

/**
 * 在画布上绘制一段数学文本，返回总宽度。
 * y 是基线位置（不是垂直中心），与 canvas 的 alphabetic 基线一致。
 */
export function drawMath(
  ctx: CanvasRenderingContext2D,
  src: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: MathAlign = 'center',
  weight = '',
): number {
  const { parts, total } = place(ctx, tokenize(src), size, weight)
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = color
  for (const run of parts) {
    cx += run.gap * size
    ctx.font = `${weight ? `${weight} ` : ''}${run.size}px ${run.italic ? MATH_FONT : MAIN_FONT}`
    // 下标下移、上标上移，按主字号算
    const dy = run.script === -1 ? size * 0.2 : run.script === 1 ? -size * 0.36 : 0
    ctx.fillText(run.text, cx, y + dy)
    cx += run.width
  }
  ctx.restore()
  return total
}
