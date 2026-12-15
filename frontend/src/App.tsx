import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { currentTheme, saveTheme, type Theme } from './theme'
import type { Lesson } from './types'
import { ResizableContent } from './ui/ResizableContent'
import { SceneSection } from './ui/SceneSection'
import { Timeline } from './ui/Timeline'

interface HeaderProps {
  chapterId: string
  sceneTitle: string
  sceneIndex: number
  sceneCount: number
  stepTitle: string
  stepIndex: number
  stepCount: number
  onNavigate: (id: string) => void
}

/**
 * 官方 block sidebar-08 的页面顶栏：SidebarTrigger + 竖分隔线 + Breadcrumb，
 * 桌面显示「当前章节 / 当前步骤」，窄屏按官方写法只留当前步骤；右侧是阅读位置。
 * 无步骤的章节（如小结）只显示当前章节本身：一个「小结」面包屑，不出现空步骤/分隔符，
 * 阅读位置也省掉「步骤 x / y」；有步骤的章节保持原样。
 * 顶栏随阅读位置更新：这里的触发器是桌面折叠/展开侧栏的唯一入口（页脚只留主题行），
 * 移动端也由它打开抽屉，状态都来自 SidebarProvider。
 */
function PageHeader({ chapterId, sceneTitle, sceneIndex, sceneCount, stepTitle, stepIndex, stepCount, onNavigate }: HeaderProps) {
  const { open, isMobile, openMobile } = useSidebar()
  const expanded = isMobile ? openMobile : open
  const chapterHref = `#${encodeURIComponent(chapterId)}`
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate(chapterId)
  }
  return (
    <header data-page-header className="flex h-16 shrink-0 items-center gap-2 border-b border-border/60">
      <div className="flex min-w-0 flex-1 items-center gap-2 px-4">
        <SidebarTrigger
          aria-label={expanded ? '收起导航' : '展开导航'}
          data-page-sidebar-trigger
          data-mobile-sidebar-trigger
          className="-ml-1"
        />
        <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-auto" />
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="min-w-0 flex-nowrap">
            {stepCount === 0 ? (
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbLink
                  href={chapterHref}
                  onClick={go}
                  aria-current="page"
                  data-breadcrumb-chapter
                  data-breadcrumb-step
                  className="block truncate font-normal text-foreground"
                >
                  {sceneTitle}
                </BreadcrumbLink>
              </BreadcrumbItem>
            ) : (
              <>
                <BreadcrumbItem className="hidden md:inline-flex">
                  <BreadcrumbLink href={chapterHref} onClick={go} data-breadcrumb-chapter>
                    {sceneTitle}
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
                <BreadcrumbItem className="min-w-0">
                  <BreadcrumbPage className="block truncate" data-breadcrumb-step>{stepTitle}</BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
        <span data-reading-progress className="ml-auto hidden shrink-0 pl-2 text-xs text-muted-foreground tabular-nums md:block">
          {stepCount === 0
            ? `第 ${sceneIndex + 1} / ${sceneCount} 节`
            : `第 ${sceneIndex + 1} / ${sceneCount} 节 · 步骤 ${stepIndex + 1} / ${stepCount}`}
        </span>
      </div>
    </header>
  )
}

export function App({ lesson }: { lesson: Lesson }) {
  const [theme, setTheme] = useState<Theme>(() => currentTheme())
  const [active, setActive] = useState({ scene: 0, step: 0 })
  const contentRef = useRef<HTMLDivElement>(null)
  /** 正文列；ScrollArea 的视口在它里面。 */
  const scrollRef = useRef<HTMLElement>(null)
  const navigationFrame = useRef(0)

  const navigate = useCallback((id: string, restore = false) => {
    const target = document.getElementById(id)
    if (!target || !contentRef.current?.contains(target)) return
    const hash = `#${encodeURIComponent(id)}`
    if (!restore && window.location.hash !== hash) {
      try {
        // 只有显式导航添加历史；普通滚动不制造浏览器历史记录。
        window.history.pushState(null, '', hash)
      } catch {
        // 某些 file:// 环境不允许 History API，仍可使用原生锚点。
        window.location.hash = hash
      }
    }
    if (navigationFrame.current) cancelAnimationFrame(navigationFrame.current)
    navigationFrame.current = requestAnimationFrame(() => {
      navigationFrame.current = 0
      // 等窄屏目录撤销 inert 后再把焦点交给正文。
      target.focus({ preventScroll: true })
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: restore || reducedMotion ? 'auto' : 'smooth', block: 'start' })
    })
  }, [])

  useEffect(() => {
    const restoreHash = () => {
      try {
        const id = decodeURIComponent(window.location.hash.slice(1))
        if (id) navigate(id, true)
      } catch {
        // 手工输入的无效转义片段不影响正文阅读。
      }
    }
    let initialRestore = true
    const stopInitialRestore = () => { initialRestore = false }
    const settleInitialLayout = () => { if (initialRestore) restoreHash() }
    restoreHash()
    window.addEventListener('hashchange', restoreHash)
    window.addEventListener('popstate', restoreHash)
    window.addEventListener('load', settleInitialLayout)
    window.addEventListener('pointerdown', stopInitialRestore, { passive: true })
    window.addEventListener('wheel', stopInitialRestore, { passive: true })
    window.addEventListener('keydown', stopInitialRestore)
    // 内嵌字体、图片的初次布局完成后再校准一次，但不打断已经开始的阅读。
    void document.fonts.ready.then(settleInitialLayout)
    return () => {
      initialRestore = false
      window.removeEventListener('hashchange', restoreHash)
      window.removeEventListener('popstate', restoreHash)
      window.removeEventListener('load', settleInitialLayout)
      window.removeEventListener('pointerdown', stopInitialRestore)
      window.removeEventListener('wheel', stopInitialRestore)
      window.removeEventListener('keydown', stopInitialRestore)
      if (navigationFrame.current) cancelAnimationFrame(navigationFrame.current)
    }
  }, [lesson, navigate])

  // 阅读位置而非“已读”记录：越过视口 40% 线的最后一块（步骤或无步骤章节块），页底则选最后一块。
  useEffect(() => {
    const root = contentRef.current
    // 正文在 ScrollArea 的视口里滚动，不再是文档滚动。
    const scroller = scrollRef.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null
    if (!root || !scroller) return
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-scene][data-step]'))
    let raf = 0
    const update = () => {
      raf = 0
      if (!blocks.length) return
      // 40% 线是相对正文视口顶部的（顶栏在视口上方，不能把顶栏高度算进阅读位置）。
      const line = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.4
      let cur = blocks[0]
      for (const b of blocks) {
        if (b.getBoundingClientRect().top <= line) cur = b
        else break
      }
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      if (maxScroll > 1 && scroller.scrollTop >= maxScroll - 2) cur = blocks[blocks.length - 1]
      const scene = Number(cur.dataset.scene)
      const step = Number(cur.dataset.step)
      setActive((prev) => (prev.scene === scene && prev.step === step ? prev : { scene, step }))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    const observer = new ResizeObserver(onScroll)
    observer.observe(root)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [lesson])

  const changeTheme = (t: Theme) => {
    setTheme(t)
    saveTheme(t)
  }

  const scene = lesson.scenes[active.scene] ?? lesson.scenes[0]
  // 无步骤章节（小结）没有当前步骤；标题与阅读位置按章节本身显示。
  const step = scene.steps[active.step] ?? scene.steps[0]

  return (
    // 官方 Tooltip 文档要求应用顶层包一层 TooltipProvider：侧栏收起态的信息卡共用这一份延迟配置。
    <TooltipProvider>
      <SidebarProvider className="h-screen overflow-clip">
            <a href="#lesson-content" className="skip-link">跳到正文</a>
        <Timeline lesson={lesson} active={active} theme={theme} onTheme={changeTheme} onNavigate={navigate} />
        {/* 正文列是官方 SidebarInset（<main>）：顶部是 sidebar-08 的页面顶栏，内容照旧由 ScrollArea 滚动。 */}
        <SidebarInset ref={scrollRef} data-main-scroll className="min-h-0 min-w-0 flex-1">
          <PageHeader
            chapterId={`chapter-${scene.id}`}
            sceneTitle={scene.title}
            sceneIndex={active.scene}
            sceneCount={lesson.scenes.length}
            stepTitle={step?.title ?? ''}
            stepIndex={step ? active.step : 0}
            stepCount={scene.steps.length}
            onNavigate={navigate}
          />
          {/* 正文用 shadcn 的 ScrollArea 滚动：自定义滚动条，随主题变色。 */}
          <ScrollArea className="min-h-0 flex-1">
            <div id="lesson-content" ref={contentRef} tabIndex={-1} className="min-w-0">
              <ResizableContent>
                {lesson.intro && (
                  <section id={`intro-${lesson.intro.id}`} className="mb-16 min-w-0" aria-labelledby={`intro-title-${lesson.intro.id}`}>
                    <h1 className="mb-3 text-2xl font-semibold" id={`intro-title-${lesson.intro.id}`}>{lesson.intro.title}</h1>
                    <div className="typeset typeset-docs" dangerouslySetInnerHTML={{ __html: lesson.intro.body }} />
                    {lesson.intro.figure && (
                      /* 配图容器与各步骤的图示容器用同一个 Card 写法：结构 h1 → 正文 → 配图 → 收尾不变。 */
                      <Card className="mt-5 flex-row justify-center gap-0 p-6">{lesson.intro.figure}</Card>
                    )}
                    {lesson.intro.outro && (
                      <div className="typeset typeset-docs mt-5" dangerouslySetInnerHTML={{ __html: lesson.intro.outro }} />
                    )}
                  </section>
                )}
                {lesson.scenes.map((s, i) => (
                  <SceneSection key={s.id} scene={s} index={i} theme={theme} last={i === lesson.scenes.length - 1} />
                ))}
                {/* 页脚：所有滚动内容的最底部（跟在第 7 节小结之后），随正文滚动，不固定在视口。 */}
                <footer data-page-footer className="mt-10 -mb-4 text-center text-xs tracking-wide text-muted-foreground text-balance sm:mt-12 sm:-mb-8">
                  <Separator data-page-footer-separator className="mb-4" />
                  Designed by SeanX &amp; Implemented by{' '}
                  {/* 型号用官方 Badge 的 outline 默认配色，不覆盖主题色。 */}
                  <Badge
                    variant="outline"
                    data-footer-model
                    className="align-middle"
                  >
                    DeepSeek-V4.1-Flash-1214
                  </Badge>
                </footer>
              </ResizableContent>
            </div>
          </ScrollArea>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
