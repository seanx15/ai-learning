import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { LegendBadge } from './LegendBadge'

/**
 * 演示底部的小框卡片组：统一用原生 Card 槽位（CardHeader / CardContent / CardFooter）排版，
 * 每张卡片在 CardAction 里带一个「最大化 / 还原」图标按钮。
 *
 * 最大化状态是卡片组自己的本地 state：同一时间只有一张卡片最大化；点另一张时前一张自动还原。
 * 最大化卡片占满整行并排到组内第一位（DOM 顺序一起调整，视觉顺序、Tab 顺序和读屏顺序一致）。
 * 卡片始终是 aspect-square：最大化后宽 = 行宽，高 = 宽；其余卡片保持原来的方格尺寸。
 *
 * 卡片由 `DemoCard` 渲染，并带上稳定的 `cardKey`；父级把 `cardKey` 同样用作 React key，
 * `DemoCards` 据此把最大化的那张排到最前面。
 */
const CARD_GAP = 16

/** 从子元素上取卡片标识：优先 cardKey 属性，其次 React key（Children.toArray 会给 key 加 `.$` 前缀）。 */
function cardKeyOf(child: ReactNode): string | null {
  if (!isValidElement(child)) return null
  const prop = (child.props as { cardKey?: unknown }).cardKey
  if (typeof prop === 'string') return prop
  if (typeof child.key === 'string') return child.key.replace(/^\.\$/, '')
  return null
}

interface DemoCardsContextValue {
  maximized: string | null
  toggle: (key: string) => void
}

const DemoCardsContext = createContext<DemoCardsContextValue | null>(null)

export interface DemoCardsProps {
  /**
   * 方格卡片的最小宽度（px）。网格按它算出当前一行能放几列：首帧用
   * `repeat(auto-fit, minmax(minColumn, 1fr))` 兜底，量到实际宽度后按同一结果显式铺轨道，
   * 这样最大化时其余卡片不会因为 auto-fit 塌缩而改变大小。
   */
  minColumn: number
  /**
   * 最多排几列。默认不限（按 auto-fit 的列数）；backprop 的六张卡片原来是两组三列，
   * 宽屏下也保持三列一行，避免重新流成五列 + 一张落单。
   */
  maxColumns?: number
  /** 网格的附加类。 */
  className?: string
  children: ReactNode
}

export function DemoCards({ minColumn, maxColumns, className, children }: DemoCardsProps) {
  const gridRef = useRef<HTMLDivElement>(null)
  const [maximized, setMaximized] = useState<string | null>(null)
  const [layout, setLayout] = useState({ width: 0, gap: CARD_GAP })
  const toggle = useCallback((key: string) => setMaximized((prev) => (prev === key ? null : key)), [])
  const value = useMemo(() => ({ maximized, toggle }), [maximized, toggle])

  useLayoutEffect(() => {
    const el = gridRef.current
    if (!el) return
    const measure = () => {
      const width = el.clientWidth
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0
      setLayout((prev) => (prev.width === width && prev.gap === gap ? prev : { width, gap }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])

  const items = Children.toArray(children)
  const count = items.length
  // 一行最多放几列（与 auto-fit 的算法一致）；卡片不足一行时 auto-fit 会折叠空轨道，所以有效列数是 min(卡片数, 可容纳轨道数)。
  // 显式铺同样多的轨道后，最大化的卡片跨满全部列；空位留在行尾，其余卡片尺寸与正常状态一致。
  const maxTracks = Math.max(1, Math.floor((layout.width + layout.gap) / (minColumn + layout.gap)))
  // 与 auto-fit 的有效列数一致：先看一行最多放几列，再看卡片数与列数上限；
  // 卡片不足一行时 auto-fit 会折叠空轨道，这里按卡片数铺轨道，宽度与正常状态相同。
  const tracks = Math.max(1, Math.min(count, maxColumns ?? count, maxTracks))
  const autoFit = `repeat(auto-fit, minmax(${minColumn}px, 1fr))`
  const gridTemplateColumns = layout.width > 0 ? `repeat(${tracks}, minmax(0, 1fr))` : autoFit

  const ordered = useMemo(() => {
    if (!maximized) return items
    const index = items.findIndex((child) => cardKeyOf(child) === maximized)
    if (index <= 0) return items
    return [items[index], ...items.slice(0, index), ...items.slice(index + 1)]
  }, [items, maximized])

  return (
    <DemoCardsContext.Provider value={value}>
      <div
        ref={gridRef}
        className={cn('grid min-w-0 items-start gap-4', className)}
        style={{ gridTemplateColumns }}
        data-demo-cards
      >
        {ordered}
      </div>
    </DemoCardsContext.Provider>
  )
}

type DemoCardProps = Omit<ComponentProps<'section'>, 'title' | 'children'> & {
  /** 稳定的卡片标识，同时用于最大化按钮的 data-card-maximize 与排序。 */
  cardKey: string
  title: ReactNode
  description?: ReactNode
  /** 底栏：图例、公式或说明；不传时不渲染 CardFooter。 */
  footer?: ReactNode
  /** CardContent 的附加类（表格撑满、内容居中之类）。 */
  contentClassName?: string
  /** CardFooter 的附加类。 */
  footerClassName?: string
  /** CardTitle 的附加类。 */
  titleClassName?: string
  /** CardDescription 的附加类。 */
  descriptionClassName?: string
  children: ReactNode
}

/**
 * 一张小框卡片：aspect-square 的网格项 + 原生 Card 槽位。
 * 头部固定为「标题 + 副标题/读数 + 行尾最大化按钮」，主体占满剩余区域，底栏放图例/公式/说明。
 */
export function DemoCard({
  cardKey,
  title,
  description,
  footer,
  contentClassName,
  footerClassName,
  titleClassName,
  descriptionClassName,
  children,
  className,
  ...rest
}: DemoCardProps) {
  const ctx = useContext(DemoCardsContext)
  const maximized = ctx?.maximized === cardKey
  const label = maximized ? '还原' : '最大化'

  return (
    <section
      {...rest}
      data-demo-card={cardKey}
      data-maximized={maximized ? 'true' : 'false'}
      className={cn('aspect-square min-w-0', maximized && 'col-span-full', className)}
    >
      <Card size="sm" className="h-full min-w-0">
        <CardHeader>
          <CardTitle className={titleClassName}>{title}</CardTitle>
          {description !== undefined && (
            <CardDescription className={cn('text-xs', descriptionClassName)}>{description}</CardDescription>
          )}
          <CardAction>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-card-maximize={cardKey}
              aria-label={label}
              aria-pressed={maximized}
              title={maximized ? '还原为方格卡片' : '最大化，占满整行'}
              onClick={() => ctx?.toggle(cardKey)}
            >
              {maximized ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className={cn('min-h-0 flex-1', contentClassName)}>{children}</CardContent>
        {footer !== undefined && <CardFooter className={cn('min-h-10', footerClassName)}>{footer}</CardFooter>}
      </Card>
    </section>
  )
}

/** 底栏图例：一排可换行的小标签，高度与公式/说明底栏一致。 */
export function CardLegend({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground', className)}>{children}</div>
}

/** 底栏公式：居中排版，字号与图例一致。 */
export function CardFormula({ html, className }: { html: string; className?: string }) {
  return <div className={cn('flex w-full justify-center text-[11px]', className)} dangerouslySetInnerHTML={{ __html: html }} />
}

/** 底栏说明：小字号次要文字。 */
export function CardNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-[11px] leading-snug text-muted-foreground', className)}>{children}</p>
}

/**
 * 输入空间 / 隐藏表示等样本散点图共用的图例。
 * 点按目标值编码：目标 1 = 实心目标色圆点，目标 0 = 空心（目标色描边、暗底）圆点；
 * 与目标不符 = 红色圆环；当前样本 = 前景色虚线圆环。swatch 的颜色与图里的圆环/圆点逐一对应。
 * `plane` 只用于第 4 节梯度下降（sigmoid）输入空间的三维视图：额外标出函数值 = 0.5 的平面与二维分界线的对应关系；
 * 第 1/2/3 节的阶跃曲面三维视图不画 0.5 平面，也不传 plane。
 */
export function SpaceLegend({ current = true, plane = false }: { current?: boolean; plane?: boolean }) {
  return (
    <CardLegend>
      <LegendBadge swatch={<span data-legend-swatch="target-1" className="size-2.5 rounded-full border-2 border-target bg-target" aria-hidden />}>目标 1</LegendBadge>
      <LegendBadge swatch={<span data-legend-swatch="target-0" className="size-2.5 rounded-full border-2 border-target bg-panel" aria-hidden />}>目标 0</LegendBadge>
      <LegendBadge swatch={<span data-legend-swatch="mismatch" className="size-2.5 rounded-full border-2 border-destructive" aria-hidden />}>与目标不符</LegendBadge>
      {current && <LegendBadge swatch={<span data-legend-swatch="current" className="size-2.5 rounded-full border border-dashed border-fg" aria-hidden />}>当前样本</LegendBadge>}
      {plane && (
        <LegendBadge
          swatch={<span data-legend-swatch="plane" className="h-2.5 w-4 rounded-[2px] border border-neg/60 bg-neg/15" aria-hidden />}
        >
          函数值 = 0.5 平面
        </LegendBadge>
      )}
    </CardLegend>
  )
}
