import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { BookOpen, ChevronRight, Moon, Sun } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import type { Theme } from '../theme'
import type { Lesson } from '../types'

interface Props {
  lesson: Lesson
  /** 当前步骤：场景下标和步骤下标 */
  active: { scene: number; step: number }
  theme: Theme
  onTheme: (t: Theme) => void
  onNavigate: (id: string) => void
}

/**
 * 左侧目录，结构对齐官方 block sidebar-08（base-vega）：
 * - SidebarHeader：官方品牌条（图标方块 + 标题/副标题两行，收起态只留图标）；
 * - SidebarContent：nav-main 式的 Collapsible 章节列表（可多开，当前章行尾带步骤进度 badge）；
 * - SidebarFooter：只放官方 SidebarMenuButton 主题行（图标 + 主题 + 当前配色），贴侧栏底部；
 * - SidebarRail 保留官方边缘拖拽条。
 * 章节行只做导航（可选中，isActive 跟随阅读位置）：点行跳到本节标题，不改步骤列表的展开状态；
 * 步骤列表的展开/收起只由行尾官方 SidebarMenuAction 箭头（CollapsibleTrigger）负责，箭头随 aria-expanded 旋转；
 * 滚动进入某章时自动展开该章，允许多开。
 * 章节行首是章节序号的数字方块（官方 icon 模式的形制，图标内容换成本章序号 1–7），
 * 展开态是「数字方块 + 标题」，收起成 3rem icon 栏时只留数字方块；当前章的数字方块用主色高亮，
 * 收起态的 Tooltip 与展开态行尾的进度 badge 继续标出「第 N 节 · 标题 · 步骤 M/K」；
 * 无步骤的章节（如小结）不显示步数、展开箭头和步骤子项，Tooltip 只有「第 N 节 · 标题」。
 * 折叠/展开由正文顶栏的触发器负责（页脚不再放重复的触发器）。
 * 目录展开 16rem、收起 3rem 的尺寸与官方 token 一致；移动端由官方固定抽屉承载。
 */
export function Timeline({ lesson, active, theme, onTheme, onNavigate }: Props) {
  const { isMobile, openMobile, setOpenMobile, state } = useSidebar()
  /** 抽屉因导航而关闭时，不把焦点抢回触发器；焦点由 App 交给正文。 */
  const restoreFocus = useRef(true)
  /** 移动端抽屉打开：焦点圈进目录，正文 inert。 */
  const overlay = isMobile && openMobile
  const expanded = state === 'expanded'
  /**
   * 展开的章节集合：多开。行尾箭头只切换这一章；
   * 初始只开当前章，正文滚到别的章节（active.scene 变化）时把新章节加入集合、不关闭别的章。
   */
  const [openScenes, setOpenScenes] = useState<ReadonlySet<number>>(() => new Set([active.scene]))
  useEffect(() => {
    setOpenScenes((current) => {
      if (current.has(active.scene)) return current
      const next = new Set(current)
      next.add(active.scene)
      return next
    })
  }, [active.scene])
  const setSceneOpen = (index: number, next: boolean) => {
    setOpenScenes((current) => {
      if (current.has(index) === next) return current
      const updated = new Set(current)
      if (next) updated.add(index)
      else updated.delete(index)
      return updated
    })
  }

  // 移动端抽屉：打开时正文 inert、焦点进目录、Tab 循环、Esc 关闭；关闭后焦点回到触发器。
  useLayoutEffect(() => {
    if (!overlay) return
    const panel = document.querySelector<HTMLElement>('[data-slot="sidebar"][data-mobile="true"]')
    const main = document.querySelector<HTMLElement>('[data-slot="sidebar-inset"]')
    if (!panel || !main) return
    const trigger = document.querySelector<HTMLElement>('[data-mobile-sidebar-trigger]')
    const oldOverflow = document.body.style.overflow
    main.inert = true
    main.setAttribute('aria-hidden', 'true')
    document.body.style.overflow = 'hidden'
    const focusable = () => Array.from(panel.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[hidden], [inert]'))
    focusable()[0]?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpenMobile(false)
      } else if (event.key === 'Tab') {
        const items = focusable()
        const first = items[0]
        const last = items[items.length - 1]
        const focused = document.activeElement
        if (event.shiftKey && (focused === first || !panel.contains(focused))) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && (focused === last || !panel.contains(focused))) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    const keepFocusInside = (event: FocusEvent) => {
      if (!panel.contains(event.target as Node)) focusable()[0]?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', keepFocusInside)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', keepFocusInside)
      document.body.style.overflow = oldOverflow
      main.inert = false
      main.removeAttribute('aria-hidden')
      if (restoreFocus.current) trigger?.focus({ preventScroll: true })
      restoreFocus.current = true
    }
  }, [overlay, setOpenMobile])

  /** 普通左键点击才接管：保留链接的新标签页、复制地址等原生行为。返回是否已按应用内导航处理。 */
  const go = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
    event.preventDefault()
    if (overlay) {
      restoreFocus.current = false
      setOpenMobile(false)
    }
    onNavigate(id)
    return true
  }

  const themeLabel = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'

  return (
    <Sidebar
      collapsible="icon"
      data-overlay={overlay}
      data-expanded={expanded}
      role={overlay ? 'dialog' : undefined}
      aria-modal={overlay ? true : undefined}
          aria-label={overlay ? '目录' : undefined}
    >
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            {/* 官方 sidebar-08 的 TeamSwitcher 位置：图标方块 + 两行标题，收起态只剩图标。 */}
            <SidebarMenuButton size="lg" asChild tooltip={lesson.series} data-brand>
            <a href="#intro-goal" onClick={(event) => { go(event, 'intro-goal') }} aria-label={`${lesson.series}，回到导言`}>
                <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <BookOpen className="size-4" aria-hidden />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                  <span className="truncate font-medium">{lesson.series}</span>
                  <span className="truncate text-xs text-sidebar-foreground/60">{lesson.title}</span>
                </div>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
          <nav aria-label="目录" className="flex min-h-0 flex-1 flex-col">
          <SidebarGroup data-nav="main">
            {/* overflow-hidden：展开过渡的前几帧面板还很窄，标签文字不能撑出横向滚动条。 */}
            <SidebarGroupLabel className="overflow-hidden">章节</SidebarGroupLabel>
            {/* 官方 nav-main：每章一个 Collapsible；章节行只负责导航（可选中），
                行尾箭头是官方 CollapsibleTrigger，只控制该章步骤列表的展开/收起（多开）。 */}
            <SidebarMenu>
              {lesson.scenes.map((scene, i) => {
                const chapterId = `chapter-${scene.id}`
                const chapterOpen = openScenes.has(i)
                const current = i === active.scene
                // 展开态的当前章行尾是步骤进度；收起态进度改写在 Tooltip 里（步骤 badge 隐藏）。
                const stepProgress = current && scene.steps.length > 0
                  ? ` · 步骤 ${Math.min(active.step, scene.steps.length - 1) + 1}/${scene.steps.length}`
                  : ''
                const chapterTooltip = `第 ${i + 1} 节 · ${scene.title}${stepProgress}`
                return (
                  <Collapsible
                    key={scene.id}
                    open={chapterOpen}
                    onOpenChange={(next) => setSceneOpen(i, next)}
                    render={<SidebarMenuItem />}
                  >
                    <SidebarMenuButton asChild isActive={current} tooltip={chapterTooltip} data-scene-chip={i}>
                      <a
                        href={`#${encodeURIComponent(chapterId)}`}
                        // 章节行只做导航：跳到本节标题；展开/收起只由行尾箭头负责，点行不改变展开状态。
                        onClick={(event) => { go(event, chapterId) }}
                        aria-label={`第 ${i + 1} 节 ${scene.title}`}
                        aria-current={current ? 'page' : undefined}
                      >
                        <span className="relative flex size-4 shrink-0 items-center justify-center" aria-hidden>
                          {/* 章节序号做成小方块：展开/收起态都是它，当前章用主色底高亮。 */}
                          <span
                            aria-hidden
                            data-scene-number={i + 1}
                            className={`flex size-5 shrink-0 items-center justify-center rounded-md text-[11px] font-medium tabular-nums ${
                              current
                                ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                                : 'bg-sidebar-accent text-sidebar-foreground'
                            }`}
                          >
                            {i + 1}
                          </span>
                        </span>
                        <span className="group-data-[collapsible=icon]:hidden">{scene.title}</span>
                      </a>
                    </SidebarMenuButton>
                    {/* 官方 SidebarMenuBadge：展开态的当前章显示步骤进度，icon 收起态由官方类名隐藏。 */}
                    {current && scene.steps.length > 0 && (
                      <SidebarMenuBadge
                        data-scene-progress={`${active.step + 1}/${scene.steps.length}`}
                        className="group-has-data-[sidebar=menu-action]/menu-item:right-7"
                      >
                        {active.step + 1}/{scene.steps.length}
                      </SidebarMenuBadge>
                    )}
                    {scene.steps.length > 0 && (
                      <>
                        <CollapsibleTrigger
                          render={
                            <SidebarMenuAction
                              className="aria-expanded:rotate-90"
                              data-scene-action={i}
                              aria-label={`${chapterOpen ? '收起' : '展开'}第 ${i + 1} 节 ${scene.title}的步骤`}
                            />
                          }
                        >
                          <ChevronRight aria-hidden />
                        </CollapsibleTrigger>
                        <CollapsibleContent keepMounted>
                          <SidebarMenuSub>
                            {scene.steps.map((step, j) => {
                              const id = `step-${scene.id}-${step.id}`
                              const stepCurrent = i === active.scene && j === active.step
                              return (
                                <SidebarMenuSubItem key={step.id}>
                                  <SidebarMenuSubButton asChild isActive={stepCurrent}>
                                    <a
                                      href={`#${encodeURIComponent(id)}`}
                                      onClick={(event) => { go(event, id) }}
                                      aria-current={stepCurrent ? 'step' : undefined}
                                    >
                                      <span>{step.era ? `${step.era} · ` : ''}{step.title}</span>
                                    </a>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              )
                            })}
                          </SidebarMenuSub>
                        </CollapsibleContent>
                      </>
                    )}
                  </Collapsible>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      {/* 官方 nav-user 的位置：footer 只放主题切换一行（图标 + 主题 + 当前配色，收起态只剩图标），贴侧栏底部。 */}
      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="主题"
              aria-label={themeLabel}
              onClick={() => onTheme(theme === 'dark' ? 'light' : 'dark')}
              data-theme-toggle
            >
              {theme === 'dark' ? <Sun aria-hidden /> : <Moon aria-hidden />}
              <span className="group-data-[collapsible=icon]:hidden">主题</span>
              <span className="ml-auto text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
                {theme === 'dark' ? '深色' : '浅色'}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
