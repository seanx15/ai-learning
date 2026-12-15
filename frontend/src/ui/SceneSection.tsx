import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import type { Theme } from '../theme'
import type { AnyScene, DemoHandle, Step } from '../types'
import { CodePanel } from './CodePanel'
import { DebugBar } from './DebugBar'
import type { PlaybackState } from '../playback/PlaybackController'

/** 图示容器：Card 的表面按项目配色写回（1px 描边、24px 内边距、8px 圆角），只换结构不改观感。 */
const FIGURE_CARD = 'mt-5 flex-row justify-center gap-0 p-6'
/** 正文里的占位标记：图示插在两段正文之间，而不是一律排到最后。 */
const FIGURE_MARK = '<div data-step-figure></div>'

/** 一个步骤里的演示：演示本体；场景提供了代码时，再附上单步控制条和代码面板。 */
function DemoBlock({ scene, step, theme }: { scene: AnyScene; step: Step<DemoHandle>; theme: Theme }) {
  const demoRef = useRef<DemoHandle>(null)
  const [playback, setPlayback] = useState<PlaybackState>({ status: 'ready', line: -1, committedLine: -1, total: 0 })
  const [speed, setSpeed] = useState(1)
  const Demo = scene.Demo!

  useEffect(() => {
    const d = demoRef.current
    if (!d) return
    step.setup?.(d)
    setPlayback(d.state())
  }, [step])

  const onPlayback = useCallback((state: PlaybackState) => setPlayback(state), [])

  const onAuto = () => {
    const d = demoRef.current
    if (!d) return
    if (d.state().status === 'playing') {
      d.stop()
      return
    }
    void d.auto()
  }

  // 单步控制条 + 代码面板：与播放状态绑定。默认排在演示卡之后；
  // 场景声明 codeInside 时交给演示自己插到画布与卡片之间（反向传播，逐行播放时代码与画布同屏）。
  const codeChrome = scene.code ? (
    <>
      {!scene.codeStatic && (
        <Card className="gap-0 px-5 py-2.5">
          <DebugBar
            state={playback}
            speed={speed}
            onSpeed={setSpeed}
            onReset={() => demoRef.current?.reset()}
            onPrev={() => demoRef.current?.prev()}
            onNext={() => void demoRef.current?.next()}
            onAuto={onAuto}
          />
        </Card>
      )}
      <CodePanel
        title={scene.code.title}
        code={scene.code.code}
        language={scene.code.language}
        codeBlock={scene.id}
        line={scene.codeStatic ? -1 : playback.line}
        dimOthers={!scene.codeStatic}
        // 反向传播的 12 行代码限高：逐行播放时当前行自动滚进可见范围。
        contentClassName={scene.codeStatic ? undefined : 'max-h-64'}
      />
    </>
  ) : null

  return (
    <div className="mt-5 flex min-w-0 flex-col gap-3" data-playback-status={playback.status}>
      {/* 演示容器本身是 Card：demo-container 类名（容器查询与断言）和 1px 描边 + 16px 内边距都保持不变。 */}
      <Card className="demo-container p-4">
        <Demo ref={demoRef} onPlayback={onPlayback} speed={speed} theme={theme} code={scene.codeInside ? codeChrome : undefined} />
      </Card>
      {!scene.codeInside && codeChrome}
    </div>
  )
}

/**
 * 一节内容：标题和简介，然后是按顺序排列的步骤，每步的说明下方是它的图示或演示。
 * 没有步骤的章节（如小结）只在标题下渲染 summary，并把整节作为滚动侦测的一个块
 * （data-scene / data-step=0），这样读到页底时阅读位置仍落在本节。
 */
export function SceneSection({ scene, index, theme, last = false }: { scene: AnyScene; index: number; theme: Theme; last?: boolean }) {
  const hasSteps = scene.steps.length > 0
  return (
    <section
      className={last ? 'min-w-0 scroll-mt-8' : 'mb-24 min-w-0 scroll-mt-8'}
      id={`chapter-${scene.id}`}
      tabIndex={-1}
      aria-labelledby={`chapter-title-${scene.id}`}
      data-scene={hasSteps ? undefined : index}
      data-step={hasSteps ? undefined : 0}
    >
      <header className={hasSteps ? 'mb-10' : undefined}>
        <div className="text-xs font-medium tracking-wide text-muted-foreground">第 {index + 1} 节</div>
        <h1 className="mt-1 text-2xl font-semibold" id={`chapter-title-${scene.id}`}>{scene.title}</h1>
        <div className="typeset typeset-docs mt-2" dangerouslySetInnerHTML={{ __html: scene.summary }} />
      </header>
      {hasSteps && (
        <div className="flex flex-col gap-14">
          {scene.steps.map((s, j) => (
          <article
            key={s.id}
            id={`step-${scene.id}-${s.id}`}
            data-scene={index}
            data-step={j}
            tabIndex={-1}
            aria-labelledby={`step-title-${scene.id}-${s.id}`}
            className="min-w-0 scroll-mt-8"
          >
            <div className="mb-1 text-xs text-muted-foreground">
              步骤 {j + 1} / {scene.steps.length}
            </div>
            {s.era && (
              <Badge variant="secondary" data-era={s.era} className="mb-1 h-auto px-2 py-0 text-sm font-semibold text-highlight">
                {s.era}
              </Badge>
            )}
            <h2 className="mb-3 text-lg font-semibold" data-testid="step-title" id={`step-title-${scene.id}-${s.id}`}>
              {s.title}
            </h2>
            {(() => {
              // 图示放在正文的占位标记处：每一步可以有多张图（figures），按占位顺序交替渲染；
              // 只有一张图时沿用 figure；没有占位标记时仍排在正文后面。
              const figures = s.figures ?? (s.figure ? [s.figure] : [])
              const parts = s.body.split(FIGURE_MARK)
              return (
                <>
                  {parts.map((part, i) => (
                    <Fragment key={i}>
                      {part && (
                        <div
                          className={i === 0 ? 'typeset typeset-docs' : 'typeset typeset-docs mt-6'}
                          dangerouslySetInnerHTML={{ __html: part }}
                        />
                      )}
                      {figures[i] && (
                        <Card className={FIGURE_CARD} data-step-figure="" data-figure-index={i}>
                          {figures[i]}
                        </Card>
                      )}
                    </Fragment>
                  ))}
                  {figures.slice(parts.length).map((figure, i) => (
                    <Card key={`extra-${i}`} className={FIGURE_CARD} data-step-figure="" data-figure-index={parts.length + i}>
                      {figure}
                    </Card>
                  ))}
                </>
              )
            })()}
            {s.extra && (
              <div className="mt-5 flex min-w-0 flex-col gap-3" data-step-extra>
                {s.extra}
              </div>
            )}
            {s.demo && scene.Demo && <DemoBlock scene={scene} step={s} theme={theme} />}
            {s.after && (
              <div className="mt-6 flex min-w-0 flex-col gap-3" data-step-after>
                {s.after}
              </div>
            )}
            {s.outro && (
              <div className="typeset typeset-docs mt-6" data-step-outro dangerouslySetInnerHTML={{ __html: s.outro }} />
            )}
          </article>
          ))}
        </div>
      )}
    </section>
  )
}
