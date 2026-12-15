import { existsSync, renameSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkMath from 'remark-math'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'
import katex from 'katex'

/**
 * 用项目自己的 KaTeX 渲染公式。
 * rehype-katex 自带另一版本的 KaTeX，它输出的上下标类名与本项目引入的样式不同版本，
 * 下标和上标会保持正文字号、位置也不对。渲染和样式必须来自同一个包。
 */
function katexMath() {
  const names = (node: any): string[] => {
    const cls = node?.properties?.className
    return Array.isArray(cls) ? cls : typeof cls === 'string' ? cls.split(/\s+/) : []
  }
  const text = (node: any): string => {
    if (node.type === 'text') return node.value
    return (node.children ?? []).map(text).join('')
  }
  const render = (tex: string, displayMode: boolean) => ({
    type: 'raw',
    value: katex.renderToString(tex, { displayMode, throwOnError: false, output: 'htmlAndMathml' }),
  })
  return () => (tree: any) => {
    const walk = (node: any) => {
      if (!Array.isArray(node.children)) return
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i]
        if (child.type !== 'element') continue
        // 行内公式：<code class="language-math math-inline">
        if (child.tagName === 'code' && names(child).includes('math-inline')) {
          node.children[i] = render(text(child), false)
          continue
        }
        // 独立公式：<pre><code class="language-math math-display">
        const inner = child.children?.[0]
        if (child.tagName === 'pre' && inner?.tagName === 'code' && names(inner).includes('math-display')) {
          node.children[i] = render(text(inner), true)
          continue
        }
        walk(child)
      }
    }
    walk(tree)
  }
}

/**
 * 把 .md 文件按 <!-- @name --> 标记切成若干段，每段渲染成 HTML。
 * 导入方式：import content from './content.md'，得到 Record<string, string>。
 */
function markdownSections(): Plugin {
  return {
    name: 'markdown-sections',
    enforce: 'pre',
    async transform(_code, id) {
      if (!id.endsWith('.md')) return
      const [file] = id.split('?')
      const src = await readFile(file, 'utf8')
      const parts = src.split(/^<!--\s*@([\w:-]+)\s*-->\s*$/m)
      const out: Record<string, string> = {}
      for (let i = 1; i < parts.length; i += 2) {
        const html = await unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkMath)
          .use(remarkRehype, { allowDangerousHtml: true })
          .use(katexMath())
          .use(rehypeStringify, { allowDangerousHtml: true })
          .process(parts[i + 1] ?? '')
        out[parts[i]] = String(html)
      }
      return { code: `export default ${JSON.stringify(out)}`, map: null }
    },
  }
}

/** KaTeX 的样式里每种字体列了 woff2、woff、ttf 三种格式，只保留 woff2，其余全部内联进单文件。 */
function katexWoff2Only(): Plugin {
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('katex') || !id.endsWith('.css')) return
      return code.replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("[a-z]+"\)/g, '')
    },
  }
}

export default defineConfig(({ mode }) => {
  // 单场景预览：AI_LEARNING_HARNESS=<场景 id> 时只构建这一节，产物写到 AI_LEARNING_OUT（默认 dist-harness）。
  // 各场景可以互不干扰地构建和截图，不会被别的场景里的半成品拖垮。
  const harness = process.env.AI_LEARNING_HARNESS
  if (harness) {
    return {
      resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
      // 源码浏览器用 ?raw 直接导入仓库根目录下 courseware/ 的真实源码；开发服务器允许访问上一级目录。
      server: { fs: { allow: [resolve(import.meta.dirname, '..')] } },
      plugins: [markdownSections(), katexWoff2Only(), react(), tailwindcss(), viteSingleFile()],
      build: {
        assetsInlineLimit: 100 * 1024 * 1024,
        cssCodeSplit: false,
        chunkSizeWarningLimit: 4000,
        // 不清空输出目录：并行开发时各场景的预览页共存，一次构建不会删掉别人的产物。
        emptyOutDir: false,
        outDir: process.env.AI_LEARNING_OUT ?? 'dist-harness',
        rollupOptions: { input: { [harness]: resolve(import.meta.dirname, `harness/${harness}.html`) } },
      },
    }
  }
  const lesson = mode.startsWith('lesson') ? mode.slice('lesson'.length) : '01'
  // 系列产物命名：AI-NN.html（--mode lesson01 → AI-01.html，lesson02 → AI-02.html，依此类推）。
  const page = `AI-${lesson}.html`
  return {
    // shadcn 组件用 @/ 指向 src。
    resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
    // 源码浏览器用 ?raw 直接导入仓库根目录下 courseware/ 的真实源码；开发服务器允许访问上一级目录。
    server: { fs: { allow: [resolve(import.meta.dirname, '..')] } },
    plugins: [
      markdownSections(),
      katexWoff2Only(),
      react(),
      tailwindcss(),
      viteSingleFile(),
      renameHtml(page),
    ],
    build: {
      // 所有资源（字体、图片）都内联，产物是一个可离线打开的 HTML。
      assetsInlineLimit: 100 * 1024 * 1024,
      cssCodeSplit: false,
      chunkSizeWarningLimit: 4000,
      rollupOptions: {
        input: { [`lesson-${lesson}`]: resolve(import.meta.dirname, 'index.html') },
      },
    },
  }
})

/** Vite 按入口文件名输出 HTML，这里改成系列命名的 AI-NN.html（如 AI-01.html）。 */
function renameHtml(name: string): Plugin {
  return {
    name: 'rename-html',
    apply: 'build',
    closeBundle() {
      const dir = resolve(import.meta.dirname, 'dist')
      const from = resolve(dir, 'index.html')
      if (existsSync(from)) renameSync(from, resolve(dir, name))
    },
  }
}
