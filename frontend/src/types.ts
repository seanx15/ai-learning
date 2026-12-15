import type { ComponentType, ReactNode, RefAttributes } from 'react'
import type { Theme } from './theme'
import type { PlaybackState } from './playback/PlaybackController'

/** 演示组件通过 ref 暴露给场景的接口。 */
export interface DemoHandle {
  /** 回到"尚未执行"的状态 */
  reset(): void
  /** 执行下一行代码；已经到末尾时返回 false */
  next(): Promise<boolean>
  /** 回退一行 */
  prev(): boolean
  /** 从当前行连续执行到末尾 */
  auto(): Promise<void>
  /** 暂停并保留当前帧；auto 或 next 可继续。 */
  stop(): void
  state(): PlaybackState
  /** 当前执行到的代码行，-1 表示尚未开始 */
  line(): number
  /** 代码总行数 */
  lines(): number
}

export interface DemoProps {
  /** 一个状态源同时驱动控制条和代码高亮。 */
  onPlayback?: (state: PlaybackState) => void
  /** 动画速度倍率 */
  speed: number
  /** 当前主题，演示据此重画 */
  theme: Theme
  /** 场景把单步控制条 + 代码面板构造好后传进来；只有 codeInside 的场景会用它，演示自己决定插在画布与卡片之间 */
  code?: ReactNode
}

export interface Step<H> {
  id: string
  title: string
  /** 步骤说明（HTML） */
  body: string
  /** 历史坐标，例如"1958"。有值时显示在步骤标题上方。 */
  era?: string
  /** 这一步的图示，显示在说明下方 */
  figure?: ReactNode
  /** 多张图示：按正文里 `<div data-step-figure></div>` 占位出现的顺序与正文交替渲染；没有占位时依次排在正文后。 */
  figures?: ReactNode[]
  /** 演示区的附加内容（例如内嵌的代码浏览器），显示在正文/图示之后、演示之前 */
  extra?: ReactNode
  /** 演示之后的收尾（HTML），显示在演示下方，用来引出下一步（例如一句引语） */
  outro?: string
  /** 演示之后的附加 React 内容（例如回放步骤下方直接跟源码 Tabs+CodeBlock）；显示在演示之后、outro 之前 */
  after?: ReactNode
  /** 这一步下方内嵌演示（场景需要提供 Demo） */
  demo?: boolean
  /** 演示挂载时调用一次，让它进入这一步对应的状态 */
  setup?: (demo: H) => void
}

/** 场景在演示下方展示的代码：官方 Code Block 的数据源（不是 HTML）。 */
export interface SceneCode {
  /** 代码块标题（文件名或函数名） */
  title: string
  /** 源码全文 */
  code: string
  /** shiki 语言 id，例如 python */
  language: string
}

export interface Scene<H extends DemoHandle = DemoHandle> {
  id: string
  title: string
  /** 场景简介/章节级内容（HTML）：有步骤时显示在标题下；无步骤时承载本节全部内容（表格、收尾段直接跟在简介后）。 */
  summary: string
  /** 演示的代码（官方 Code Block 渲染）；默认排在演示卡之后，codeInside 时由演示插到画布与卡片之间 */
  code?: SceneCode
  /** 代码是静态展示：演示的播放不是按代码行推进的，不显示单步控制条、也不高亮行（梯度下降演示）。 */
  codeStatic?: boolean
  /** 代码面板放进演示内部（画布与卡片之间），由演示渲染 props.code；缺省时仍排在演示卡之后。 */
  codeInside?: boolean
  /** 交互演示。带 demo 的步骤各自挂载一份。 */
  Demo?: ComponentType<DemoProps & RefAttributes<H>>
  /** 步骤列表；可以为空（例如小结）：此时整节只有标题与 summary，不再渲染步骤块。 */
  steps: Step<H>[]
}

/** 场景的具体演示接口各不相同，列表里统一按这个类型处理。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyScene = Scene<any>

export interface Lesson {
  id: string
  /** 系列名（侧栏品牌第一行与品牌 tooltip 共用；以后 AI-02 等同系列讲次沿用）。 */
  series: string
  title: string
  /** 整次分享的目标，放在第一节之前，不属于任何一节。 */
  intro?: {
    id: string
    title: string
    /** 引子正文（HTML），显示在配图之前 */
    body: string
    /** 引子配图 */
    figure?: ReactNode
    /** 配图之后的收尾（HTML），用来引出第一节 */
    outro?: string
  }
  scenes: AnyScene[]
}
