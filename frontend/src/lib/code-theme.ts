/**
 * 代码语法高亮的配色主题（供官方 Code Block 的 shiki 高亮器使用）。
 *
 * 颜色全部指向这套页面自己的主题 token（CSS 变量）：shiki 把 token 的颜色原样写进
 * `--shiki-light` / `--shiki-dark`，实际渲染时由 CSS 变量随深浅主题解析，
 * 因此不需要硬编码任何颜色，换主题时高亮颜色自动跟着变。
 *
 * 配色取自配色规范：
 * - 关键字、存储类型（def / return / for / if / and / or / not / import …）→ 橘色 `--pos`（主强调色）
 * - 函数定义名、内置函数（range / len / float…）、类与类型名 → 青绿 `--target`
 * - 数字、语言常量（None / True / False）、内置类型 → 蓝色 `--neg`
 * - 注释与 docstring → 次级文字色 `--muted-foreground`；字符串 → 青绿 `--target`
 * - 标识符、运算符、标点保持默认文字色 `--fg`
 */
const tokenColors = [
  {
    scope: [
      'keyword.control',
      'keyword.other',
      'keyword.declaration',
      'keyword.operator.word',
      'keyword.operator.logical',
      'keyword.operator.new',
      'storage',
    ],
    settings: { foreground: 'var(--pos)' },
  },
  {
    // 只给函数定义名（def 后面的名字）、内置函数（range/len/float…）、类与类型名上青绿。
    // 注意不要匹配 meta.function-call.*：Python 语法里函数调用的包装 scope 会把参数、部分表达式一起包进去
    // （如 `sigmoid(w1 * a1` 整段同色），会让调用里的变量和外面的变量颜色不一致，看起来"怪"。
    scope: [
      'entity.name.function',
      'support.function',
      'entity.name.type',
      'entity.name.class',
      'support.class',
    ],
    settings: { foreground: 'var(--target)' },
  },
  {
    scope: ['constant.numeric', 'constant.language', 'support.type', 'support.type.builtin'],
    settings: { foreground: 'var(--neg)' },
  },
  {
    scope: ['comment', 'string.quoted.docstring'],
    settings: { foreground: 'var(--muted-foreground)' },
  },
  {
    scope: ['string'],
    settings: { foreground: 'var(--target)' },
  },
]

const theme = (name: string, type: 'light' | 'dark') => ({
  name,
  type,
  colors: {
    'editor.background': 'transparent',
    'editor.foreground': 'var(--fg)',
  },
  tokenColors,
})

export const LESSON_CODE_LIGHT = theme('lesson-code-light', 'light')
export const LESSON_CODE_DARK = theme('lesson-code-dark', 'dark')
