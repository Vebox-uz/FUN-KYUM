#!/usr/bin/env python3
"""Create the small, original QuizBlast PNG app icons with only Python's stdlib."""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "client" / "public" / "icons"
INK = (31, 41, 38)
RED = (240, 90, 58)
PAPER = (255, 248, 236)


def inside(point: tuple[float, float], polygon: list[tuple[float, float]]) -> bool:
    x, y = point
    result = False
    previous = polygon[-1]
    for current in polygon:
        x1, y1 = current
        x2, y2 = previous
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            result = not result
        previous = current
    return result


def distance_to_edge(point: tuple[float, float], start: tuple[float, float], end: tuple[float, float]) -> float:
    x, y = point
    x1, y1 = start
    x2, y2 = end
    dx, dy = x2 - x1, y2 - y1
    length = dx * dx + dy * dy
    amount = 0 if not length else max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / length))
    return math.hypot(x - (x1 + amount * dx), y - (y1 + amount * dy))


def polygon_pixel(point: tuple[float, float], polygon: list[tuple[float, float]], stroke: float):
    if any(distance_to_edge(point, polygon[index - 1], polygon[index]) <= stroke for index in range(len(polygon))):
        return INK
    if inside(point, polygon):
        return RED
    return None


def render(size: int) -> bytes:
    base = 512
    scale = size / base
    diamond = [(256, 18), (494, 256), (256, 494), (18, 256)]
    bolt = [(277, 69), (161, 246), (245, 246), (226, 430), (351, 226), (267, 226)]
    diamond = [(x * scale, y * scale) for x, y in diamond]
    bolt = [(x * scale, y * scale) for x, y in bolt]
    stroke = 14 * scale
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            point = (x + 0.5, y + 0.5)
            color = (248, 244, 235)
            if inside(point, diamond):
                color = RED
                if any(distance_to_edge(point, diamond[index - 1], diamond[index]) <= stroke for index in range(4)):
                    color = INK
            if inside(point, bolt):
                color = PAPER
                if any(distance_to_edge(point, bolt[index - 1], bolt[index]) <= 4 * scale for index in range(len(bolt))):
                    color = INK
            row.extend(color)
        rows.append(bytes(row))
    raw = b"".join(rows)
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        (ROOT / f"icon-{size}.png").write_bytes(render(size))


if __name__ == "__main__":
    main()
