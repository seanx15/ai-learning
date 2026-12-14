/**
 * 把主题里的 oklch() 颜色转成 rgb()/rgba()。
 * 主题变量是 shadcn/ui 的 oklch token，而 canvas 2D 取色和 three.js 的 Color 只认 sRGB 写法。
 */
export function cssColor(value: string): string {
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/i.exec(value.trim())
  if (!m) return value
  const L = Number(m[1]) / (m[2] === '%' ? 100 : 1)
  const C = Number(m[3])
  const H = Number(m[4])
  const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] === '%' ? 100 : 1)
  const rad = (H * Math.PI) / 180
  const a = C * Math.cos(rad)
  const b = C * Math.sin(rad)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
  const rgb = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ].map((c) => Math.round(Math.min(1, Math.max(0, gamma(c))) * 255))
  return alpha < 1 ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
}
