// 直接打包 courseware/ 下的真实源码：Vite 的 ?raw 把文件内容作为字符串内联进单文件产物。
import dataSource from '../../../../../courseware/src/data.py?raw'
import mlpSource from '../../../../../courseware/src/mlp.py?raw'

/** 从源码里找出某个顶层函数的行（从 0 起），用来静态标出 train_step。 */
export function functionLines(code: string, name: string): number[] {
  const rows = code.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  const start = rows.findIndex((row) => row.startsWith(`def ${name}(`))
  if (start < 0) return []
  const lines = [start]
  for (let i = start + 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.trim() === '') {
      lines.push(i)
      continue
    }
    if (!/^\s/.test(row)) break
    lines.push(i)
  }
  while (lines.length > 0 && rows[lines[lines.length - 1]].trim() === '') lines.pop()
  return lines
}

export interface CodeFile {
  path: string
  name: string
  language: string
  code: string
  /** 静态高亮的行（从 0 起）；只有 mlp.py 里的 train_step 有。 */
  highlightLines?: number[]
}

const normalize = (text: string) => text.replace(/\r\n?/g, '\n')

const MLP_CODE = normalize(mlpSource)
const DATA_CODE = normalize(dataSource)

export const DEFAULT_CODE_FILE = 'mlp.py'

export const CODE_FILES: CodeFile[] = [
  {
    path: 'mlp.py',
    name: 'mlp.py',
    language: 'python',
    code: MLP_CODE,
    highlightLines: functionLines(MLP_CODE, 'train_step'),
  },
  { path: 'data.py', name: 'data.py', language: 'python', code: DATA_CODE },
]
