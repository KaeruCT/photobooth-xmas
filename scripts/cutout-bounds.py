"""Measure every non-opaque pixel in shipped RGBA PNGs, using only stdlib."""

import json
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def alpha_bounds(path):
    data = path.read_bytes()
    offset, compressed = 8, bytearray()
    while offset < len(data):
        length = struct.unpack_from(">I", data, offset)[0]
        kind = data[offset + 4 : offset + 8]
        chunk = data[offset + 8 : offset + 8 + length]
        if kind == b"IHDR":
            width, height, depth, color, _, _, interlace = struct.unpack(
                ">IIBBBBB", chunk
            )
            if (depth, color, interlace) != (8, 6, 0):
                raise ValueError(f"Expected noninterlaced RGBA8: {path}")
        if kind == b"IDAT":
            compressed.extend(chunk)
        offset += length + 12
    raw = zlib.decompress(compressed)
    stride = width * 4
    previous = bytearray(stride)
    left, top, right, bottom = width, height, 0, 0
    columns = {}
    for y in range(height):
        start = y * (stride + 1)
        method = raw[start]
        row = bytearray(raw[start + 1 : start + 1 + stride])
        for i in range(stride):
            a = row[i - 4] if i >= 4 else 0
            b = previous[i]
            c = previous[i - 4] if i >= 4 else 0
            if method == 1:
                prediction = a
            elif method == 2:
                prediction = b
            elif method == 3:
                prediction = (a + b) // 2
            elif method == 4:
                p = a + b - c
                distances = (abs(p - a), abs(p - b), abs(p - c))
                prediction = (a, b, c)[distances.index(min(distances))]
            elif method == 0:
                prediction = 0
            else:
                raise ValueError("Invalid PNG filter")
            row[i] = (row[i] + prediction) & 255
        for x in range(width):
            if row[x * 4 + 3] < 255:
                columns.setdefault(x, []).append(y)
                left, top = min(left, x), min(top, y)
                right, bottom = max(right, x + 1), max(bottom, y + 1)
        previous = row
    if right <= left:
        raise ValueError(f"No openings: {path}")
    groups = []
    for x in sorted(columns):
        if not groups or x > groups[-1][-1] + 1:
            groups.append([])
        groups[-1].append(x)
    openings = [
        {
            "x": g[0] / width,
            "y": min(min(columns[x]) for x in g) / height,
            "width": len(g) / width,
            "height": (
                max(max(columns[x]) for x in g) + 1 - min(min(columns[x]) for x in g)
            )
            / height,
        }
        for g in groups
    ]
    return {
        "x": left / width,
        "y": top / height,
        "width": (right - left) / width,
        "height": (bottom - top) / height,
    }, openings


if __name__ == "__main__":
    path = ROOT / "public/assets.json"
    manifest = json.loads(path.read_text())
    for item in manifest["cutouts"]:
        if item["src"]:
            bounds, openings = alpha_bounds(ROOT / "public" / item["src"].lstrip("/"))
            if "--check" in sys.argv:
                assert item.get("openingBounds") == bounds, (
                    f"Stale bounds: {item['id']}"
                )
            item["openingBounds"] = bounds
            if item["id"] in {
                "santa-reindeer-penguin",
                "three-elves",
                "santa-two-reindeer",
            }:
                assert len(openings) == 3
                if "--check" in sys.argv:
                    assert item.get("openings") == openings, (
                        f"Stale openings: {item['id']}"
                    )
                item["openings"] = openings
    if "--write" in sys.argv:
        path.write_text(json.dumps(manifest, indent=2) + "\n")
    else:
        print(
            json.dumps(
                {x["id"]: x["openingBounds"] for x in manifest["cutouts"] if x["src"]}
            )
        )
