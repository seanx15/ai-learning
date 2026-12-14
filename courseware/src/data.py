"""MNIST：从本地 data/ 读取（IDX 格式）、归一化到 0–1、one-hot 标签，以及训练/测试划分。

四个 .gz 文件放在 courseware/data/ 下；这里只读本地文件，不联网。
"""

import gzip
import struct
from pathlib import Path
from typing import NamedTuple

import numpy as np

DATA_DIR = Path(__file__).resolve().parents[1] / "data"

# 本地数据文件：放在 data/ 下，缺一不可。
FILES = (
    "train-images-idx3-ubyte.gz",
    "train-labels-idx1-ubyte.gz",
    "t10k-images-idx3-ubyte.gz",
    "t10k-labels-idx1-ubyte.gz",
)

# IDX 魔数低字节的数据类型码
IDX_DTYPES = {
    0x08: np.uint8,
    0x09: np.int8,
    0x0B: ">i2",
    0x0C: ">i4",
    0x0D: ">f4",
    0x0E: ">f8",
}


class Mnist(NamedTuple):
    """MNIST 的官方训练/测试划分。x 是 (样本数, 784) 的 0–1 灰度，t 是 one-hot 目标。"""

    x_train: np.ndarray
    t_train: np.ndarray
    x_test: np.ndarray
    t_test: np.ndarray


def read_idx(path: Path) -> np.ndarray:
    """读 IDX 格式的 .gz 文件：4 字节魔数（2 字节 0、1 字节类型码、1 字节维数），随后是各维长度。"""
    with gzip.open(path, "rb") as f:
        magic, code, ndim = struct.unpack(">HBB", f.read(4))
        if magic != 0 or code not in IDX_DTYPES:
            raise ValueError(f"{path.name}：不是 IDX 文件")
        shape = struct.unpack(">" + "I" * ndim, f.read(4 * ndim))
        data = np.frombuffer(f.read(), dtype=IDX_DTYPES[code])
    return data.reshape(shape)


def one_hot(labels: np.ndarray, n_classes: int = 10) -> np.ndarray:
    """标签 3 → [0, 0, 0, 1, 0, 0, 0, 0, 0, 0]。"""
    out = np.zeros((len(labels), n_classes))
    out[np.arange(len(labels)), labels] = 1.0
    return out


def load_mnist(root: Path = DATA_DIR) -> Mnist:
    """读本地 data/ 下的四个 MNIST 文件，返回归一化到 0–1 的图像和 one-hot 标签。"""
    root = Path(root)
    missing = [name for name in FILES if not (root / name).is_file()]
    if missing:
        raise FileNotFoundError(
            "缺少本地 MNIST 数据文件：" + ", ".join(missing)
            + f"。请把四个 .gz 文件放到 {root}/；这里不联网读取。"
        )

    def images(name: str) -> np.ndarray:
        return read_idx(root / name).reshape(-1, 784).astype(np.float64) / 255.0

    def labels(name: str) -> np.ndarray:
        return one_hot(read_idx(root / name))

    return Mnist(
        images("train-images-idx3-ubyte.gz"),
        labels("train-labels-idx1-ubyte.gz"),
        images("t10k-images-idx3-ubyte.gz"),
        labels("t10k-labels-idx1-ubyte.gz"),
    )
