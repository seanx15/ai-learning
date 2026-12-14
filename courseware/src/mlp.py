"""多层感知机：纯 numpy 手推前向与反向。"""

from typing import Callable, NamedTuple

import numpy as np


class Params(NamedTuple):
    """sizes 是 [输入数, 隐藏层..., 输出数]；W[l]、b[l] 按层存放。"""

    sizes: list[int]
    W: list[np.ndarray]
    b: list[np.ndarray]


class Cache(NamedTuple):
    """一次前向的中间结果，反向要用：输入 x、各层加权和 ins、各层激活值 a。"""

    x: np.ndarray
    ins: list[np.ndarray]
    a: list[np.ndarray]


class Grads(NamedTuple):
    """delta[l] 是修正误差 Δ；dW、db 是权重的修正量（−∂E/∂W、−∂E/∂b）。"""

    delta: list[np.ndarray]
    dW: list[np.ndarray]
    db: list[np.ndarray]


class Step(NamedTuple):
    """一步训练的记录：前向的 cache、反向的 grads、更新前后的参数、这一步前向算出的损失。"""

    cache: Cache
    grads: Grads
    before: Params
    after: Params
    loss: float


def sigmoid(z: np.ndarray) -> np.ndarray:
    """g(z) = 1 / (1 + e^−z)。"""
    return 1.0 / (1.0 + np.exp(-z))


def dSigmoid(z: np.ndarray, a: np.ndarray) -> np.ndarray:
    """g'(z) = g(z)(1 − g(z)) = a(1 − a)；a 是该点的输出，z 不参与计算。"""
    return a * (1.0 - a)


def init_params(sizes: list[int], rng: np.random.Generator, scale: float = 0.5) -> Params:
    """W[l] 在 (−scale, scale) 上均匀分布，b[l] 全 0。rng 是 numpy 的随机数发生器。"""
    W, b = [], []
    for l in range(len(sizes) - 1):
        W.append((rng.random((sizes[l + 1], sizes[l])) * 2 - 1) * scale)
        b.append(np.zeros(sizes[l + 1]))
    return Params(sizes, W, b)


def clone_params(p: Params) -> Params:
    """复制一份参数（数组是深拷贝）。"""
    return Params(list(p.sizes), [w.copy() for w in p.W], [bb.copy() for bb in p.b])


def forward(p: Params, x: np.ndarray, act: Callable) -> Cache:
    """前向：逐层算 in = W·a + b、a = g(in)。返回 cache。"""
    ins, a = [], []
    cur = x
    for l in range(len(p.W)):
        z = p.W[l] @ cur + p.b[l]
        ins.append(z)
        cur = act(z)
        a.append(cur)
    return Cache(x, ins, a)


def backward(p: Params, cache: Cache, t: np.ndarray, dact: Callable) -> Grads:
    """反向：输出层 Δ = (t − a) × g'(in)，隐藏层 Δ = (Wᵀ·Δ_next) × g'(in)；乘号两侧逐元素相乘。

    再用"修正误差 × 它的输入"得到 dW = Δ·a_prevᵀ、db = Δ。
    """
    L = len(p.W)
    delta = [None] * L  # 先占位，再从输出层往回逐层填
    out = cache.a[L - 1]
    delta[L - 1] = (t - out) * dact(cache.ins[L - 1], out)
    for l in range(L - 2, -1, -1):
        back = p.W[l + 1].T @ delta[l + 1]
        delta[l] = back * dact(cache.ins[l], cache.a[l])
    dW, db = [], []
    for l in range(L):
        src = cache.x if l == 0 else cache.a[l - 1]
        dW.append(np.outer(delta[l], src))
        db.append(delta[l].copy())
    return Grads(delta, dW, db)


def update(p: Params, g: Grads, lr: float) -> None:
    """沿修正量走一步：W += lr·dW，b += lr·db。"""
    for l in range(len(p.W)):
        p.W[l] += lr * g.dW[l]
        p.b[l] += lr * g.db[l]


def loss(a: np.ndarray, t: np.ndarray) -> float:
    """半平方误差 E = ½ Σ_k (t_k − a_k)²。"""
    d = t - a
    return 0.5 * float(d @ d)


def train_step(p, x, t, lr):
    cache = forward(p, x, sigmoid)
    E = loss(cache.a[-1], t)
    g = backward(p, cache, t, dSigmoid)
    before = clone_params(p)
    update(p, g, lr)
    after = clone_params(p)
    return Step(cache, g, before, after, E)
