/**
 * 演示下方的代码面板（官方 Code Block）展示的源码。
 * 与 content.md 里的正文分开存放：代码块不再是构建期生成的 HTML，而是运行时由 shiki 高亮。
 */
export const DESCENT_CODE = `# 一步梯度下降：四个样本的误差加总，更新 w_1、w_2（偏置固定）
dw1 = dw2 = 0.0
for x1, x2, t in samples:
    y = sigmoid(w1 * x1 + w2 * x2 + w0)    # 输出
    delta = (t - y) * y * (1 - y)          # 误差 × 斜率
    dw1 += delta * x1                      # Δw_1 累加
    dw2 += delta * x2                      # Δw_2 累加
w1 += lr * dw1
w2 += lr * dw2`

export const DESCENT_CODE_META = { title: 'train_step（一步梯度下降）', language: 'python' } as const
