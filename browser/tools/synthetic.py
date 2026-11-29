"""Rebuild the synthetic corpus without importing the PyTorch reference."""

VOCABULARY = 1890


def synthetic_text():
    chars = [chr(0x4E00 + (37 * i + 17 * (i // 13) + 71 * (i // 97)) % (VOCABULARY - 3))
             for i in range(128 * 150)]
    return "\n".join("".join(chars[i:i + 128]) for i in range(0, len(chars), 128))
