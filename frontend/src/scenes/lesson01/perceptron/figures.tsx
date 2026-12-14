import mark1 from '../../../assets/mark1-perceptron.jpg'
import mark1Front from '../../../assets/mark1-front.jpg'
import { MarkIFigure } from '../figures'

/**
 * Mark I 的两张照片与原理图：正面与操作照片并排在上，原理图在下。
 * 照片来源与授权见 assets/CREDITS.md。
 */
export function Mark1PhotoFigure() {
  return (
    <figure className="flex w-full max-w-[900px] flex-col items-center gap-5">
      <div className="grid w-full gap-4 sm:grid-cols-2">
        <figure className="flex flex-col gap-2">
          <img
            src={mark1Front}
            alt="Mark I 感知机正面：左侧是成排的指示灯，中间是机柜，右侧是仪表与旋钮面板"
            width={600}
            height={473}
            className="h-auto w-full rounded-md border border-line"
          />
          <figcaption className="text-center text-xs leading-relaxed text-muted-foreground">
            Mark I 感知机正面：左侧是成排的指示灯，中间是机柜，右侧是仪表与旋钮面板。
          </figcaption>
        </figure>
        <figure className="flex flex-col gap-2">
          <img
            src={mark1}
            alt="Mark I 感知机：左侧是字母 C 的卡片，中间是操作台，右侧是成排的机柜"
            width={960}
            height={751}
            className="h-auto w-full rounded-md border border-line"
          />
          <figcaption className="text-center text-xs leading-relaxed text-muted-foreground">
            操作员把印有图案的卡片放在感光板前。照片于 1960 年 6 月公开。美国国家海军博物馆藏，公有领域。来源：
            <a
              className="text-highlight underline underline-offset-2"
              href="https://commons.wikimedia.org/wiki/File:330-PSA-80-60_(USN_710739)_(20897323365).jpg"
              target="_blank"
              rel="noreferrer"
            >
              Wikimedia Commons
            </a>
          </figcaption>
        </figure>
      </div>
      <MarkIFigure />
    </figure>
  )
}
