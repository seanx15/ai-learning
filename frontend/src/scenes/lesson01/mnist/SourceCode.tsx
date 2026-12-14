import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { CODE_FILES, DEFAULT_CODE_FILE, type CodeFile } from './codeFiles'

/** 一个源码 tab 的官方 Code Block：文件头（标题 + 复制按钮）+ 行号 + shiki 高亮。 */
function SourceFile({ file }: { file: CodeFile }) {
  const lines = useHighlightedCode(file.code, file.language)
  const marked = new Set(file.highlightLines ?? [])
  return (
    <CodeBlock data-code-block="source" data-code-file={file.path} className="min-w-0">
      <CodeBlockHeader>
        <CodeBlockTitle>{file.name}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={file.code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent lineNumbers className="max-h-[34rem] min-w-0">
        {lines.map((content, index) => {
          const active = marked.has(index)
          return (
            <CodeBlockLine
              key={index}
              data-line={index}
              data-highlighted={active ? true : undefined}
              variant={active ? 'highlighted' : 'default'}
            >
              {content}
            </CodeBlockLine>
          )
        })}
      </CodeBlockContent>
    </CodeBlock>
  )
}

/**
 * 回放步骤演示下方的源码：官方 Tabs + CodeBlock 组合，在 mlp.py / data.py 两个文件之间切换。
 * 没有外层 Card、没有"源码浏览器"标题/说明/footer；train_step 的 8 行静态高亮保留。
 */
export function SourceCode() {
  return (
    <div className="min-w-0" data-source-code>
      <Tabs defaultValue={DEFAULT_CODE_FILE} data-source-tabs className="min-w-0">
        <TabsList aria-label="源码文件">
          {CODE_FILES.map((file) => (
            <TabsTrigger key={file.path} value={file.path} data-source-tab={file.path}>
              {file.name}
            </TabsTrigger>
          ))}
        </TabsList>
        {CODE_FILES.map((file) => (
          <TabsContent key={file.path} value={file.path} data-source-panel={file.path} className="min-w-0">
            <SourceFile file={file} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
