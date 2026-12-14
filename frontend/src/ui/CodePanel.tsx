import { useEffect, useRef, type ReactNode } from 'react'
import { FileCodeIcon } from 'lucide-react'
import { cn } from 'cn'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'

const LANGUAGE_LABELS: Record<string, string> = { python: 'Python' }

export interface CodePanelProps {
  /** 文件头标题：文件名或函数名 */
  title: string
  /** 源码全文（构建期用 ?raw 嵌入，或从 trace 里拼出） */
  code: string
  /** shiki 语言 id，默认 python */
  language?: string
  /** 当前执行到的行（从 0 起）；-1 表示没有播放高亮 */
  line?: number
  /** 静态标出的行（从 0 起），例如代码浏览器里标出 train_step */
  highlightLines?: number[]
  /** 播放时把其它行变暗（反向传播的逐行演示） */
  dimOthers?: boolean
  /** 代码区的额外布局类，例如 max-h-72；不传时不限高 */
  contentClassName?: string
  /** 底栏内容；不传时显示语言与「展示代码 · 浏览器不执行 Python」 */
  footer?: ReactNode
  /** 稳定钩子：CodeBlock 上的 data-code-block 值 */
  codeBlock?: string
  /** 稳定钩子：当前代码文件（代码浏览器用） */
  codeFile?: string
}

/**
 * 代码面板：官方 shadcn Code Block（文件头 + 复制按钮 + 行号 + shiki 高亮）。
 * 在官方组件之上只补两件演示需要的行为：
 * - 当前执行行 / 静态高亮行用官方 CodeBlockLine 的 variant="highlighted" 标出（data-highlighted 作为稳定钩子）；
 * - 逐行播放时把当前行滚进代码区的可见范围（只改代码区自己的 scrollTop，不滚动页面），其它行用透明度变暗。
 */
export function CodePanel({
  title,
  code,
  language = 'python',
  line = -1,
  highlightLines,
  dimOthers = false,
  contentClassName,
  footer,
  codeBlock,
  codeFile,
}: CodePanelProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const lines = useHighlightedCode(code, language)
  const marked = new Set<number>()
  if (line >= 0) marked.add(line)
  for (const index of highlightLines ?? []) marked.add(index)
  const highlightKey = `${line}|${(highlightLines ?? []).join(',')}`
  const languageLabel = LANGUAGE_LABELS[language] ?? language

  useEffect(() => {
    const root = rootRef.current
    const pre = root?.querySelector<HTMLElement>('[data-slot="code-block-content"]')
    if (!pre) return
    const focus = line >= 0 ? [line] : (highlightLines ?? [])
    if (focus.length === 0) {
      pre.scrollTop = 0
      return
    }
    const first = Math.min(...focus)
    const last = Math.max(...focus)
    const firstEl = pre.querySelector<HTMLElement>(`[data-line="${first}"]`)
    const lastEl = pre.querySelector<HTMLElement>(`[data-line="${last}"]`)
    if (!firstEl || !lastEl) return
    const preRect = pre.getBoundingClientRect()
    const firstRect = firstEl.getBoundingClientRect()
    const lastRect = lastEl.getBoundingClientRect()
    const pad = 8
    if (firstRect.top < preRect.top + pad) {
      pre.scrollTop -= preRect.top + pad - firstRect.top
    } else if (lastRect.bottom > preRect.bottom - pad) {
      pre.scrollTop += lastRect.bottom - (preRect.bottom - pad)
    }
    // 只在行号 / 代码 / 高亮集合变化时滚动；highlightLines 每次渲染都是新数组，用字符串化后的 key 作依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, code, highlightKey])

  return (
    <CodeBlock
      ref={rootRef}
      data-code-block={codeBlock}
      data-code-file={codeFile}
      className="min-w-0"
    >
      <CodeBlockHeader>
        <CodeBlockTitle>
          <FileCodeIcon aria-hidden />
          {title}
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent lineNumbers className={cn('min-w-0', contentClassName)}>
        {lines.map((content, index) => {
          const active = marked.has(index)
          return (
            <CodeBlockLine
              key={index}
              data-line={index}
              data-highlighted={active ? true : undefined}
              variant={active ? 'highlighted' : 'default'}
              className={cn(dimOthers && line >= 0 && !active && 'opacity-40')}
            >
              {content}
            </CodeBlockLine>
          )
        })}
      </CodeBlockContent>
      <CodeBlockFooter className="flex-wrap">
        {footer ?? (
          <>
            <span>{languageLabel}</span>
            <span className="ms-auto">展示代码 · 浏览器不执行 Python</span>
          </>
        )}
      </CodeBlockFooter>
    </CodeBlock>
  )
}
