#!/usr/bin/env bash
# Offline generator for the four static PWA PNG icons under public/icons/.
#
# Derives all four icons from public/favicon.svg (kept as the single vector
# source of truth outside dist-polluting helpers):
#   - public/icons/icon-192.png          (192x192 RGBA, rounded card)
#   - public/icons/icon-512.png          (512x512 RGBA, rounded card)
#   - public/icons/icon-512-maskable.png (512x512 opaque PNG24, borderless,
#                                         scale(0.86) inside W3C safe circle)
#   - public/icons/apple-touch-icon.png  (180x180 opaque PNG24, borderless,
#                                         scale(0.94) on solid #faf9f5 paper)
#
# Supported SVG rasterizers (in preference order):
#   1. rsvg-convert (librsvg)
#   2. resvg
#   3. google-chrome / chromium / chromium-browser (--headless=new, Skia)
#
# Bare ImageMagick MSVG rasterization is intentionally NOT used because
# ImageMagick's internal MSVG renderer drops strokes lacking per-element
# stroke-opacity and produces inferior anti-aliasing. ImageMagick (`magick`)
# is used only for deterministic PNG post-processing (`-strip`,
# `-define png:exclude-chunk=date,time`, and `PNG24:` opaque flattening).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
FAVICON_SVG="${REPO_ROOT}/public/favicon.svg"
ICONS_DIR="${REPO_ROOT}/public/icons"
PAPER_HEX="#faf9f5"
MASKABLE_SCALE="0.86"
APPLE_SCALE="0.94"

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

detect_rasterizer() {
  if command -v rsvg-convert >/dev/null 2>&1; then
    echo "rsvg-convert"
  elif command -v resvg >/dev/null 2>&1; then
    echo "resvg"
  elif command -v google-chrome >/dev/null 2>&1; then
    echo "google-chrome"
  elif command -v chromium >/dev/null 2>&1; then
    echo "chromium"
  elif command -v chromium-browser >/dev/null 2>&1; then
    echo "chromium-browser"
  else
    echo ""
  fi
}

RASTERIZER="$(detect_rasterizer)"
if [[ -z "${RASTERIZER}" ]]; then
  cat >&2 <<'EOF'
ERROR: No supported SVG rasterizer found (tried rsvg-convert, resvg, google-chrome, chromium).
Refusing to fall back to bare ImageMagick MSVG. Install librsvg, resvg, or Chrome/Chromium.
EOF
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

# Derive a borderless variant SVG from public/favicon.svg: replace the rounded
# card <rect> with a full-bleed #faf9f5 backdrop and scale the emblem artwork
# uniformly about the 72x72 canvas center (36, 36).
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

rasterize_svg() {
  local svg_path="$1"
  local size="$2"
  local raw_png="$3"

  case "${RASTERIZER}" in
    rsvg-convert)
      rsvg-convert -w "${size}" -h "${size}" "${svg_path}" -o "${raw_png}"
      ;;
    resvg)
      resvg -w "${size}" -h "${size}" "${svg_path}" "${raw_png}"
      ;;
    google-chrome|chromium|chromium-browser)
      local html_path="${TMP_DIR}/render_${size}.html"
      local input_svg="${TMP_DIR}/render_input.svg"
      local full_png="${raw_png%.png}-full.png"
      local chrome_log="${TMP_DIR}/chrome.log"
      local win_w=$(( size > 600 ? size : 600 ))
      local win_h=$(( size + 200 ))
      cp "${svg_path}" "${input_svg}"
      cat > "${html_path}" <<EOF
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: ${size}px;
        height: ${size}px;
        background: transparent;
        overflow: hidden;
      }
      img {
        display: block;
        width: ${size}px;
        height: ${size}px;
      }
    </style>
  </head>
  <body>
    <img src="./render_input.svg" alt="" />
  </body>
</html>
EOF
      local html_uri
      html_uri="$(python3 -c 'import pathlib, sys; print(pathlib.Path(sys.argv[1]).resolve().as_uri())' "${html_path}")"
      if ! "${RASTERIZER}" \
        --headless=new \
        --user-data-dir="${TMP_DIR}/chrome-profile" \
        --disable-gpu \
        --hide-scrollbars \
        --force-device-scale-factor=1 \
        --default-background-color=00000000 \
        --window-size="${win_w},${win_h}" \
        --screenshot="${full_png}" \
        "${html_uri}" >"${chrome_log}" 2>&1 || [[ ! -s "${full_png}" ]]; then
        echo "ERROR: ${RASTERIZER} failed to rasterize ${svg_path} (${size}x${size}):" >&2
        cat "${chrome_log}" >&2 || true
        exit 1
      fi
      magick "${full_png}" -crop "${size}x${size}+0+0" +repage "${raw_png}"
      ;;
  esac
}

finalize_png() {
  local raw_png="$1"
  local out_png="$2"
  local opaque="$3"

  if [[ "${opaque}" == "true" ]]; then
    magick "${raw_png}" \
      -background "${PAPER_HEX}" \
      -alpha remove \
      -alpha off \
      -strip \
      -define png:exclude-chunk=date,time \
      "PNG24:${out_png}"
  else
    magick "${raw_png}" \
      -strip \
      -define png:exclude-chunk=date,time \
      "${out_png}"
  fi
}

mkdir -p "${ICONS_DIR}"

MASKABLE_SVG="${TMP_DIR}/favicon-maskable.svg"
APPLE_SVG="${TMP_DIR}/favicon-apple.svg"
build_borderless_svg "${MASKABLE_SCALE}" "${MASKABLE_SVG}"
build_borderless_svg "${APPLE_SCALE}" "${APPLE_SVG}"

echo "Rasterizing PWA icons with ${RASTERIZER}..."
rasterize_svg "${FAVICON_SVG}" 192 "${TMP_DIR}/icon-192-raw.png"
finalize_png "${TMP_DIR}/icon-192-raw.png" "${ICONS_DIR}/icon-192.png" false

rasterize_svg "${FAVICON_SVG}" 512 "${TMP_DIR}/icon-512-raw.png"
finalize_png "${TMP_DIR}/icon-512-raw.png" "${ICONS_DIR}/icon-512.png" false

rasterize_svg "${MASKABLE_SVG}" 512 "${TMP_DIR}/icon-512-maskable-raw.png"
finalize_png "${TMP_DIR}/icon-512-maskable-raw.png" "${ICONS_DIR}/icon-512-maskable.png" true

rasterize_svg "${APPLE_SVG}" 180 "${TMP_DIR}/apple-touch-icon-raw.png"
finalize_png "${TMP_DIR}/apple-touch-icon-raw.png" "${ICONS_DIR}/apple-touch-icon.png" true

echo "Generated 4 deterministic PNG icons in ${ICONS_DIR}."
