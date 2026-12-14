<!-- @intro -->
单层网络里，每个权重都直接连着输出，输出错了，按修正量调整它即可。多层网络里，隐藏神经元没有目标值：输出层的误差该由哪些权重承担、各自承担多少，并不明确。反向传播把这笔误差逐层分回去，让每个权重知道自己该改多少。

<!-- @step:stuck -->
单层网络里，每个权重都直接连着输出神经元：输出错了，按误差调整它即可。

多层网络不同。隐藏神经元没有目标值，输出层的误差该由哪些权重承担、各自承担多少，并不明确。

1969 年之后，多层网络的研究一度停滞，缺少的正是把输出层误差逐层回传到隐藏层的方法。

<!-- @step:bp-people -->
| 人物 | 背景 |
|---|---|
| 戴维·鲁梅尔哈特（David Rumelhart） | 心理学家，加州大学圣地亚哥分校，并行分布处理小组负责人 |
| 杰弗里·辛顿（Geoffrey Hinton） | 计算机科学家，深度学习先驱，2018 年图灵奖得主 |
| 罗纳德·威廉姆斯（Ronald Williams） | 计算机科学家，东北大学 |

1986 年，三人在《自然》上发表《Learning representations by back-propagating errors》，提出反向传播：把输出层的误差沿连线逐层传回，每个权重按自己对误差的责任调整。

<!-- @step:bp-model -->
演示用一个三层网络：两个输入 $a_{i=1}$、$a_{i=2}$，两个隐藏神经元 $a_{j=1}$、$a_{j=2}$，两个输出神经元 $a_{k=1}$、$a_{k=2}$。激活函数用第 4 节的 sigmoid：

$$
\begin{aligned}
g(z) &= \frac{1}{1 + e^{-z}}, & g'(z) &= g(z)\,(1 - g(z))
\end{aligned}
$$

记号用第 3 节的三层写法：输入 $i$ 指向隐藏神经元 $j$ 的权重记作 $w_{i,j}$，隐藏神经元 $j$ 指向输出神经元 $k$ 的权重记作 $w_{j,k}$；偏置写作 $w_{i=0,j}$、$w_{j=0,k}$，出发那一层的字母后面写 0。

记号上，$\Delta$ 是神经元的修正误差，$\Delta w$ 是权重的修正量（修正方向）。第 2 节的感知机规则也把权重调整量记作 $\Delta w$；那里的 $\Delta w$ 直接由 $t-y$ 与输入算出，这里要先算出每层的 $\Delta$，再乘输入得到 $\Delta w$。

四个样本的输入和目标输出如下。$a_{k=1}$ 的目标是进位，$a_{k=2}$ 的目标是本位和，两者合起来是 $a_{i=1} + a_{i=2}$ 的二进制写法：

| 样本 | $a_{i=1}$ | $a_{i=2}$ | $a_{k=1}$ | $a_{k=2}$ |
|---|---|---|---|---|
| 1 | 0 | 0 | 0 | 0 |
| 2 | 0 | 1 | 0 | 1 |
| 3 | 1 | 0 | 0 | 1 |
| 4 | 1 | 1 | 1 | 0 |

<div data-step-figure></div>

一个样本的损失取半平方损失 $E = \tfrac12\sum_k (t_k - a_k)^2$，$t_k$ 是神经元 $a_k$ 的目标值，也就是表中的后两列。输出是一组数、目标也是一组数：把两组数逐位相减、平方、再相加，就是两个向量的差的长度平方；这里写成带 $\tfrac12$ 的平方和。这里的 $E$ 只看当前这一个样本、对两个输出求和；第 4 节的 $E$ 是对四个样本求和，口径不同。

<!-- @step:bp-delta -->
下面推导带一个隐藏层的网络的反向传播。网络有三层：输入层、隐藏层、输出层。每个神经元的输出都是先算加权和、再过激活函数：

$$
\begin{aligned}
in_j &= \sum_i w_{i,j}\,a_i, & a_j &= g(in_j) \\
in_k &= \sum_j w_{j,k}\,a_j, & a_k &= g(in_k)
\end{aligned}
$$

偏置 $w_{i=0,j}$、$w_{j=0,k}$ 相当于恒为 1 的输入，不影响推导，下面的和式里省略；偏置的修正量在下面单独写。损失取当前样本所有输出神经元误差平方和的一半，$t_k$ 是输出神经元的目标值；这里只对输出 $k$ 求和，不对样本求和：

$$
\begin{aligned}
E &= \frac12 \sum_k (t_k - a_k)^2 = \sum_k E_k, & E_k &= \frac12 (t_k - a_k)^2
\end{aligned}
$$

系数 $\tfrac12$ 只为求导时抵消平方带来的 2。$E$ 是各项之和，求导时可以对每一项分别求导再相加（求和法则）；先看一个输出 $k$。

**输出层的修正误差。** 修正误差 $\Delta_k=-\frac{\partial E_k}{\partial in_k}$ 按链式法则展开：

$$
\begin{aligned}
\Delta_k &= -\frac{\partial E_k}{\partial in_k} \\
&= -\Big(\frac{\partial E_k}{\partial a_k}\Big)\Big(\frac{\partial a_k}{\partial in_k}\Big) &&\quad\text{链式法则} \\
&= -\big(-(t_k-a_k)\big)\frac{\partial g(in_k)}{\partial in_k} \\
&= (t_k-a_k)\,g'(in_k)
\end{aligned}
$$

**输出层权重。** $w_{j,k}$ 只影响第 $k$ 个输出，$\Delta w_{j,k}=-\partial E_k/\partial w_{j,k}$。按链式法则展开：

$$
\begin{aligned}
\Delta w_{j,k} &= -\frac{\partial E_k}{\partial w_{j,k}} \\
&= -\Big(\frac{\partial E_k}{\partial a_k}\Big)\Big(\frac{\partial a_k}{\partial w_{j,k}}\Big) &&\quad\text{链式法则} \\
&= (t_k-a_k)\,\frac{\partial g(in_k)}{\partial w_{j,k}} \\
&= (t_k-a_k)\,g'(in_k)\,\frac{\partial in_k}{\partial w_{j,k}} &&\quad\text{链式法则} \\
&= (t_k-a_k)\,g'(in_k)\,\frac{\partial}{\partial w_{j,k}}\Big(\sum_j w_{j,k}a_j\Big) \\
&= (t_k-a_k)\,g'(in_k)\,a_j \\
&= \Delta_k\,a_j
\end{aligned}
$$

**隐藏层的修正误差。** 修正误差 $\Delta_j=-\frac{\partial E}{\partial in_j}$ 按链式法则展开：

$$
\begin{aligned}
\Delta_j &= -\frac{\partial E}{\partial in_j} \\
&= -\sum_k \frac{\partial E_k}{\partial in_j} &&\quad\text{求和法则} \\
&= -\sum_k \Big(\frac{\partial E_k}{\partial in_k}\Big)\Big(\frac{\partial in_k}{\partial a_j}\Big)\Big(\frac{\partial a_j}{\partial in_j}\Big) &&\quad\text{链式法则} \\
&= \sum_k \Delta_k\,w_{j,k}\,\frac{\partial g(in_j)}{\partial in_j} \\
&= \Big(\sum_k w_{j,k}\,\Delta_k\Big) g'(in_j)
\end{aligned}
$$

**隐藏层权重。** $w_{i,j}$ 通过 $a_j$ 影响所有输出，$\Delta w_{i,j}=-\partial E/\partial w_{i,j}$。按链式法则展开：

$$
\begin{aligned}
\Delta w_{i,j} &= -\frac{\partial E}{\partial w_{i,j}} \\
&= -\sum_k \frac{\partial E_k}{\partial w_{i,j}} &&\quad\text{求和法则} \\
&= -\sum_k \Big(\frac{\partial E_k}{\partial a_k}\Big)\Big(\frac{\partial a_k}{\partial w_{i,j}}\Big) &&\quad\text{链式法则} \\
&= \sum_k (t_k-a_k)\,\frac{\partial g(in_k)}{\partial w_{i,j}} \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,\frac{\partial in_k}{\partial w_{i,j}} &&\quad\text{链式法则} \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,\frac{\partial}{\partial w_{i,j}}\Big(\sum_j w_{j,k}a_j\Big) \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,w_{j,k}\,\frac{\partial a_j}{\partial w_{i,j}} \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,w_{j,k}\,\frac{\partial g(in_j)}{\partial w_{i,j}} \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,w_{j,k}\,g'(in_j)\,\frac{\partial in_j}{\partial w_{i,j}} &&\quad\text{链式法则} \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,w_{j,k}\,g'(in_j)\,\frac{\partial}{\partial w_{i,j}}\Big(\sum_i w_{i,j}a_i\Big) \\
&= \sum_k (t_k-a_k)\,g'(in_k)\,w_{j,k}\,g'(in_j)\,a_i \\
&= \Big(\sum_k w_{j,k}\,\Delta_k\Big)g'(in_j)\,a_i \\
&= \Delta_j\,a_i
\end{aligned}
$$

**偏置。** 上面的和式省略了偏置；偏置相当于恒为 1 的输入，$\frac{\partial in_k}{\partial w_{j=0,k}}=1$、$\frac{\partial in_j}{\partial w_{i=0,j}}=1$，所以：

$$
\begin{aligned}
\Delta w_{j=0,k} &= -\frac{\partial E_k}{\partial w_{j=0,k}} \\
&= -\frac{\partial E_k}{\partial in_k}\,\frac{\partial in_k}{\partial w_{j=0,k}} &&\quad\text{链式法则} \\
&= \Delta_k\cdot 1 \\
&= \Delta_k \\
\Delta w_{i=0,j} &= -\frac{\partial E}{\partial w_{i=0,j}} \\
&= -\frac{\partial E}{\partial in_j}\,\frac{\partial in_j}{\partial w_{i=0,j}} &&\quad\text{链式法则} \\
&= \Delta_j\cdot 1 \\
&= \Delta_j
\end{aligned}
$$

**更新。** 参数沿修正量走一小步：

$$
\begin{aligned}
w_{i,j} &\leftarrow w_{i,j} + \alpha\,\Delta w_{i,j} \\
w_{j,k} &\leftarrow w_{j,k} + \alpha\,\Delta w_{j,k} \\
w_{i=0,j} &\leftarrow w_{i=0,j} + \alpha\,\Delta w_{i=0,j} \\
w_{j=0,k} &\leftarrow w_{j=0,k} + \alpha\,\Delta w_{j=0,k}
\end{aligned}
$$

其中 $\alpha$ 是学习率（代码里写作 `lr`）。

**算法。** 先算输出层的修正误差；再用本轮前向计算时的权重，把下一层的修正误差按连接强度加权求和、乘本层激活函数的斜率，逐层往回推。所有修正量算好之后，才一起更新参数。

演示的一步只用当前样本：当前样本的输入 $a_i$ 与目标 $t$ 进网络，算出前向输出与损失 $E$，再反向算出各层的修正误差 $\Delta$ 和修正量 $\Delta w$，最后更新一次参数；一次训练步里没有循环，也没有对其它样本的累加。换一个样本，算出的误差、修正量和 $E$ 都不同。“自动训练”从当前样本开始，按 1→2→3→4 的顺序循环，每步只更新一次；损失曲线记录每步更新后当前样本的损失，读数也是当前样本的 $E$，所以曲线会随样本起伏，整体向下。

<!-- @step:bp-use -->
演示下方的代码面板给出同一组公式的 Python 写法，当前执行到的行高亮。代码面板的 12 行就是一次训练步，代码里的名字与上面的记号一一对应：`W_j` 是输入层到隐藏层的权重（`W_j[i][j]` 对应 $w_{i,j}$），`W_k` 是隐藏层到输出层的权重（对应 $w_{j,k}$）；`W_0j`、`W_0k` 是偏置（对应 $w_{i=0,j}$、$w_{j=0,k}$），`a_i` 是当前样本的输入，`t` 是它的目标输出，`d_j`、`d_k` 是修正误差 $\Delta_j$、$\Delta_k$，`dW_j`、`dW_k` 是权重的修正量 $\Delta w$，`dW_0j`、`dW_0k` 是偏置的修正量，`lr` 是学习率（正文里的 $\alpha$）。一次训练步只用一个样本：前向、损失、反向与更新各算一次，没有循环、累加或除以样本数。

控制条逐行执行这 12 行：先算前向与当前样本的损失 $E$，再算输出层的修正误差、把它按连接强度传回隐藏层，最后用两层的修正量各更新一次参数。开启“自动训练”后，不逐行播动画，直接按当前样本逐个快速更新，每步换一个样本；损失曲线记录每步更新后当前样本的损失，与损失卡片的读数一致。
