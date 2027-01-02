#!/usr/bin/env bash
# Offline generator for the static PWA PNG icons under public/icons/ and the
# multi-size public/favicon.ico fallback.
#
# Derives all raster icons from public/favicon.svg (kept as the single vector
# source of truth outside dist-polluting helpers):
#   - public/icons/icon-192.png          (192x192 RGBA, rounded card)
#   - public/icons/icon-512.png          (512x512 RGBA, rounded card)
#   - public/icons/icon-512-maskable.png (512x512 opaque PNG24, borderless,
#                                         scale(0.86) inside W3C safe circle)
#   - public/icons/apple-touch-icon.png  (180x180 opaque PNG24, borderless,
#                                         scale(0.94) on solid #faf9f5 paper)
#   - public/favicon.ico                 (16x16, 32x32, 48x48 multi-size ICO)
#
# Uses scripts/svgRasterizer.sh (rsvg-convert -> resvg -> headless Chrome Skia;
# bare ImageMagick MSVG is never used).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
readonly SCRIPT_DIR REPO_ROOT
readonly FAVICON_SVG="${REPO_ROOT}/public/favicon.svg"
readonly FAVICON_ICO="${REPO_ROOT}/public/favicon.ico"
readonly ICONS_DIR="${REPO_ROOT}/public/icons"
readonly FAVICON_ICO_SIZES=(16 32 48)
readonly PAPER_HEX="#faf9f5"
readonly MASKABLE_SCALE="0.86"
readonly APPLE_SCALE="0.94"

# shellcheck source=./svgRasterizer.sh
source "${SCRIPT_DIR}/svgRasterizer.sh"

TMP_DIR=""

# Derives a borderless variant SVG from public/favicon.svg scaled by $1 into $2.
build_borderless_svg() {
  local scale="$1"
  local out_svg="$2"
  python3 - "${FAVICON_SVG}" "${out_svg}" "${scale}" "${PAPER_HEX}" <<'PY'
import re
import sys
from pathlib import Path

src_path, out_path, scale, paper_hex = sys.argv[1:5]
svg = Path(src_path).read_text(encoding='utf-8')
# Remove XML comments and the rounded card <rect .../> while preserving <svg>
# root attributes and all artwork elements verbatim.
open_match = re.search(r'<svg\b[^>]*>', svg, flags=re.DOTALL)
close_idx = svg.rfind('</svg>')
if not open_match or close_idx < 0:
  raise SystemExit('ERROR: invalid <svg> wrapper in public/favicon.svg')

inner = svg[open_match.end():close_idx]
inner = re.sub(r'<!--.*?-->', '', inner, flags=re.DOTALL)
inner_no_rect, count = re.subn(r'<rect\b[^>]*/>', '', inner, count=1, flags=re.DOTALL)
if count != 1:
  raise SystemExit('ERROR: expected rounded card <rect .../> in public/favicon.svg')

out = (
    f'{open_match.group(0)}\n'
    f'  <rect x="0" y="0" width="72" height="72" fill="{paper_hex}" />\n'
    f'  <g transform="translate(36 36) scale({scale}) translate(-36 -36)">\n'
    f'{inner_no_rect.strip()}\n'
    f'  </g>\n'
    f'</svg>\n'
)
Path(out_path).write_text(out, encoding='utf-8')
PY
}

main() {
  if [[ ! -f "${FAVICON_SVG}" ]]; then
    echo "ERROR: missing source SVG ${FAVICON_SVG}" >&2
    exit 1
  fi

  if ! command -v magick >/dev/null 2>&1; then
    echo "ERROR: ImageMagick 'magick' is required for PNG stripping and PNG24 output." >&2
    exit 1
  fi

  if ! command -v python3 >/dev/null 2>&1; then
    echo "ERROR: python3 is required to derive borderless SVG variants from public/favicon.svg." >&2
    exit 1
  fi

  local rasterizer
  rasterizer="$(require_rasterizer)"

  TMP_DIR="$(mktemp -d)"
  readonly TMP_DIR
  trap 'rm -rf "${TMP_DIR}"' EXIT

  mkdir -p "${ICONS_DIR}"

  local maskable_svg="${TMP_DIR}/favicon-maskable.svg"
  local apple_svg="${TMP_DIR}/favicon-apple.svg"
  build_borderless_svg "${MASKABLE_SCALE}" "${maskable_svg}"
  build_borderless_svg "${APPLE_SCALE}" "${apple_svg}"

  echo "Rasterizing PWA icons with ${rasterizer}..."
  rasterize_svg_wh "${FAVICON_SVG}" 192 192 "${TMP_DIR}/icon-192-raw.png" \
    "${rasterizer}" "transparent" "00000000" "${TMP_DIR}"
  finalize_png "${TMP_DIR}/icon-192-raw.png" "${ICONS_DIR}/icon-192.png" false "${PAPER_HEX}"

  rasterize_svg_wh "${FAVICON_SVG}" 512 512 "${TMP_DIR}/icon-512-raw.png" \
    "${rasterizer}" "transparent" "00000000" "${TMP_DIR}"
  finalize_png "${TMP_DIR}/icon-512-raw.png" "${ICONS_DIR}/icon-512.png" false "${PAPER_HEX}"

  rasterize_svg_wh "${maskable_svg}" 512 512 "${TMP_DIR}/icon-512-maskable-raw.png" \
    "${rasterizer}" "transparent" "00000000" "${TMP_DIR}"
  finalize_png "${TMP_DIR}/icon-512-maskable-raw.png" \
    "${ICONS_DIR}/icon-512-maskable.png" true "${PAPER_HEX}"

  rasterize_svg_wh "${apple_svg}" 180 180 "${TMP_DIR}/apple-touch-icon-raw.png" \
    "${rasterizer}" "transparent" "00000000" "${TMP_DIR}"
  finalize_png "${TMP_DIR}/apple-touch-icon-raw.png" \
    "${ICONS_DIR}/apple-touch-icon.png" true "${PAPER_HEX}"

  local ico_pngs=()
  local size
  for size in "${FAVICON_ICO_SIZES[@]}"; do
    local raw_ico_png="${TMP_DIR}/favicon-${size}-raw.png"
    local final_ico_png="${TMP_DIR}/favicon-${size}.png"
    rasterize_svg_wh "${FAVICON_SVG}" "${size}" "${size}" "${raw_ico_png}" \
      "${rasterizer}" "transparent" "00000000" "${TMP_DIR}"
    finalize_png "${raw_ico_png}" "${final_ico_png}" false "${PAPER_HEX}"
    ico_pngs+=("${final_ico_png}")
  done
  magick "${ico_pngs[@]}" -type TrueColorAlpha "${FAVICON_ICO}"

  echo "Generated 4 metadata-stripped PNG icons in ${ICONS_DIR} and ${FAVICON_ICO}."
}

main "$@"
