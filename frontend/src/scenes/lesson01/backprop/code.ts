/**
 * 演示下方的代码面板（官方 Code Block）展示的源码。
 * 与 content.md 里的正文分开存放：代码块不再是构建期生成的 HTML，而是运行时由 shiki 高亮。
 *
 * 一次训练步只用一个样本：当前样本的输入 a_i 与目标 t 进，前向、损失、反向与参数更新各算一次；
 * 没有循环，也没有对多个样本的累加。动画的每一行与这里的一行一一对应。
 */
export const BACKPROP_CODE = `def train_step(W_j, W_0j, W_k, W_0k, a_i, t, lr):    # 当前样本的输入 a_i 与目标 t
    in_j = a_i @ W_j + W_0j                          # 隐藏层加权和 in_j
    a_j = sigmoid(in_j)                              # a_j = g(in_j)
    in_k = a_j @ W_k + W_0k                          # 输出层加权和 in_k
    a_k = sigmoid(in_k)                              # a_k = g(in_k)
    E = 0.5 * ((t - a_k) ** 2).sum()                 # 损失 E
    d_k = (t - a_k) * a_k * (1 - a_k)                # 输出层修正误差 Δ_k
    back = d_k @ W_k.T                               # 误差按连接强度 w_{j,k} 回流
    d_j = back * a_j * (1 - a_j)                     # 隐藏层修正误差 Δ_j
    dW_j = np.outer(a_i, d_j); dW_0j = d_j           # w_{i,j}、w_{i=0,j} 的修正方向
    dW_k = np.outer(a_j, d_k); dW_0k = d_k           # w_{j,k}、w_{j=0,k} 的修正方向
    W_j += lr * dW_j; W_0j += lr * dW_0j; W_k += lr * dW_k; W_0k += lr * dW_0k`

export const BACKPROP_CODE_META = { title: 'train_step（反向传播示意）', language: 'python' } as const
