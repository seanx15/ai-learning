/**
 * 画布下方那一行说明的排版：会话只给出数据和状态，这里把它们写成一句话。
 * 记号与正文一致：输入 x₁、x₂，加权和 in、输出 y，目标 t。
 */
import katex from 'katex'
import type { Note } from './session'

const tex = (src: string) => katex.renderToString(src, { throwOnError: false })
const pair = (a: number, b: number) => `(${a}, ${b})`
const sampleTex = (x: readonly number[]) => tex(`(x_1, x_2) = ${pair(x[0], x[1])}`)
const targetTex = (t: number) => tex(`t = ${t}`)
const outputTex = (y: number) => tex(`y = ${y}`)
const verdict = (wrong: boolean, bad: string, good: string) =>
  `<b class="${wrong ? 'text-neg' : 'text-pos'}">${wrong ? bad : good}</b>`

export interface NoteText {
  html: string
  tone: 'plain' | 'good' | 'bad'
}

export function describeNote(note: Note): NoteText {
  switch (note.kind) {
    case 'idle':
      return { tone: 'plain', html: `当前权重：四行中 ${note.wrong} 行与目标不符` }
    case 'sample':
      return { tone: 'plain', html: `第 ${note.step} 步 · 样本 ${sampleTex(note.x)} · 目标 ${targetTex(note.target)}` }
    case 'verdict':
      return {
        tone: note.wrong ? 'bad' : 'good',
        html: `第 ${note.step} 步 · 样本 ${sampleTex(note.x)} · 输出 ${outputTex(note.out)} · ${verdict(note.wrong, '与目标不符，调整权重', '与目标相符，权重不变')}`,
      }
    case 'done':
      return note.wrong === 0
        ? { tone: 'good', html: `第 ${note.steps} 步后，四行全部与目标相符` }
        : { tone: 'bad', html: `已到步数上限 ${note.steps} 步：仍有 ${note.wrong} 行与目标不符` }
    case 'probe-start':
      return { tone: 'plain', html: `查看输入 ${sampleTex(note.x)}` }
    case 'probe':
      return {
        tone: note.wrong ? 'bad' : 'good',
        html: `输入 ${sampleTex(note.x)} · 输出 ${outputTex(note.out)} · 目标 ${targetTex(note.target)} · ${verdict(note.wrong, '与目标不符', '与目标相符')}`,
      }
  }
}
