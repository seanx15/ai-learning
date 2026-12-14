import katex from 'katex'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DemoCard } from '../../../ui/DemoCards'
import { CELL, TABLE_FONT } from './cards'
import { LINE, type StepValues } from './model'

const tex = (src: string) => katex.renderToString(src, { throwOnError: false })
const ERR_TEX = tex('t_k - a_k')
const DELTA_TEX = tex('\\Delta')
const DEF_TEX = tex('\\Delta = -\\partial E / \\partial in')
const fmt = (v: number, digits: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(digits)

interface Row {
  label: string
  /** 单元格的公式写法（KaTeX），与画布上的神经元标注一致 */
  tex: string
  /** 隐藏神经元没有目标值，没有误差。 */
  err: number | null | undefined
  delta: number | null
}

/** 当前样本的输出误差和各神经元的修正误差；没执行到那一行时显示问号。 */
export function DeltaPanel({ step, line }: { step: StepValues; line: number }) {
  const out = line >= LINE.deltaO
  const hidden = line >= LINE.deltaH
  const rows: Row[] = [
    { label: 'k=1', tex: 'a_{k=1}', err: out ? step.err[0] : null, delta: out ? step.delta[1][0] : null },
    { label: 'k=2', tex: 'a_{k=2}', err: out ? step.err[1] : null, delta: out ? step.delta[1][1] : null },
    { label: 'j=1', tex: 'a_{j=1}', err: undefined, delta: hidden ? step.delta[0][0] : null },
    { label: 'j=2', tex: 'a_{j=2}', err: undefined, delta: hidden ? step.delta[0][1] : null },
  ]
  return (
    <DemoCard
      cardKey="delta"
      title="误差与修正误差"
      description={<span dangerouslySetInnerHTML={{ __html: DEF_TEX }} />}
      /* 表格左右只留 2px（与真值表一致，保持原来撑满卡片的效果）；
         Table 自带一个可横向滚动的包装 div，让它占满剩余高度，表格才能继续铺满卡片。 */
      contentClassName="px-0.5 [&>[data-slot=table-container]]:h-full"
    >
      <Table className="h-full w-full table-fixed border-collapse text-center tabular-nums" style={{ fontSize: TABLE_FONT }}>
        <TableCaption className="sr-only">当前样本的输出误差与各神经元的修正误差</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className={`${CELL} h-auto w-[22%] text-center font-normal text-muted-foreground`}>神经元</TableHead>
            <TableHead scope="col" className={`${CELL} h-auto w-[36%] text-center font-normal text-muted-foreground`}>
              误差
              <span className="block text-[0.72em]" dangerouslySetInnerHTML={{ __html: ERR_TEX }} />
            </TableHead>
            <TableHead scope="col" className={`${CELL} h-auto w-[42%] text-center font-normal text-muted-foreground`}>
              修正误差
              <span className="block text-[0.72em]" dangerouslySetInnerHTML={{ __html: DELTA_TEX }} />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.label}>
              <TableHead scope="row" className={`${CELL} h-auto text-center font-normal`} dangerouslySetInnerHTML={{ __html: tex(r.tex) }} />
              <TableCell className={CELL} data-err={r.label}>
                {r.err === undefined ? '—' : r.err === null ? '?' : fmt(r.err, 3)}
              </TableCell>
              <TableCell
                className={`${CELL} ${r.delta === null ? 'text-muted-foreground' : r.delta > 0 ? 'text-pos' : r.delta < 0 ? 'text-neg' : ''}`}
                data-delta={r.label}
              >
                {r.delta === null ? '?' : fmt(r.delta, 4)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DemoCard>
  )
}
