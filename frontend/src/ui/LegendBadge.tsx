import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Badge } from '@/components/ui/badge'

/**
 * 图例里的小标签：官方 Badge 的 outline 变体，里面保留图例原有的语义色圆点。
 * 图例行本来就紧凑：收起 Badge 的固定高度和内边距，字号沿用图例的 11px，
 * 免得为了套组件把卡片里的图例挤高、把下方的图挤小。
 */
export function LegendBadge({ swatch, children, className }: { swatch?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn('h-auto gap-1 px-1.5 py-0 text-[11px] font-normal text-muted-foreground', className)}
    >
      {swatch}
      {children}
    </Badge>
  )
}
