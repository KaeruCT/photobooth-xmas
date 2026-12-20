#!/bin/sh
# Keep every nonzero-alpha pixel, including soft shadows. Originals stay untouched.
set -eu
cd "$(dirname "$0")/.."
for name in santa-hat santa-beard reindeer-antlers reindeer-red-nose; do
  magick "transparent/$name.png" -trim +repage -resize '960x960>' -depth 8 -strip -define png:color-type=6 -define png:compression-level=9 "public/assets/props/$name.png"
done
# Costume icons use the same artwork, arranged as a compact head silhouette.
magick -size 240x240 xc:none \( public/assets/props/santa-hat.png -resize 210x125 \) -gravity north -geometry +0+0 -composite \( public/assets/props/santa-beard.png -resize 155x130 \) -gravity south -geometry +0+15 -composite -depth 8 -strip -define png:color-type=6 public/assets/props/santa-thumb.png
magick -size 240x240 xc:none \( public/assets/props/reindeer-antlers.png -resize 230x150 \) -gravity north -geometry +0+0 -composite \( public/assets/props/reindeer-red-nose.png -resize 110x85 \) -gravity south -geometry +0+30 -composite -depth 8 -strip -define png:color-type=6 public/assets/props/reindeer-thumb.png
