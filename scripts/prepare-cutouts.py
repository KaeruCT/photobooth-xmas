"""Reduce user-supplied portrait cutouts without modifying the originals (macOS sips)."""

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "public/assets/cutouts"
DEST.mkdir(parents=True, exist_ok=True)
(DEST / "thumbs").mkdir(exist_ok=True)
for source in sorted((ROOT / "transparent").glob("*.png")):
    name = source.name.split("-a3")[0] + ".png"
    for size, target in [(1600, DEST / name), (240, DEST / "thumbs" / name)]:
        subprocess.run(
            ["sips", "-Z", str(size), str(source), "--out", str(target)], check=True
        )

# Measure shipped (resampled) alpha, not original artwork coordinates.
subprocess.run(
    ["python3", str(ROOT / "scripts/cutout-bounds.py"), "--write"], check=True
)
