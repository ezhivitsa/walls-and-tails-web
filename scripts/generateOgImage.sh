#!/usr/bin/env bash
# Offline generator for the static 1200x630 Open Graph social share card at
# public/og-image.png.
#
# Synthesizes a standalone 1200x630 hand-drawn notebook-paper SVG depicting a
# V4-legal 6x6 torus board excerpt (blue grid, red walls including mirrored
# wrap edges, numbered countdown trail 4->3->2->1, and green + target) beside
# the "Walls and Tails" title and "6x6 Torus Puzzle · Reverse Snake" subtitle.
#
# Supported SVG rasterizers (in preference order):
#   1. rsvg-convert (librsvg)
#   2. resvg
#   3. google-chrome / chromium / chromium-browser (--headless=new, Skia)
#
# Bare ImageMagick MSVG rasterization is intentionally NOT used because
# ImageMagick's internal MSVG renderer drops strokes lacking per-element
# stroke-opacity and produces inferior anti-aliasing. ImageMagick (`magick`)
# is used only for deterministic PNG24 flattening and metadata stripping.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_PNG="${REPO_ROOT}/public/og-image.png"
OG_WIDTH=1200
OG_HEIGHT=630
PAPER_HEX="#faf9f5"

if ! command -v magick >/dev/null 2>&1; then
  echo "ERROR: ImageMagick 'magick' is required for PNG stripping and PNG24 output." >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 is required to generate the standalone OG SVG and file URI." >&2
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

build_og_svg() {
  local out_svg="$1"
  python3 - "${out_svg}" "${OG_WIDTH}" "${OG_HEIGHT}" "${PAPER_HEX}" <<'PY'
import math
import sys
from pathlib import Path

out_path = Path(sys.argv[1])
width = int(sys.argv[2])
height = int(sys.argv[3])
paper_hex = sys.argv[4]

# Palette matching src/styles/main.css and src/renderer/theme.ts.
GRID_INK = '#7d88be'
UI_INK = '#6b77b0'
UI_INK_DEEP = '#556199'
WALL_INK = '#c93b3b'
TARGET_INK = '#2d8a56'
TAIL_INK = '#454b57'
HEAD_INK = '#232730'
HEAD_TINT = '#2f323b'
SHADOW_INK = '#6874ad'

# Board geometry on the left half of the 1200x630 canvas.
CELL = 72
GRID_N = 6
BOARD_SIZE = CELL * GRID_N  # 432
BOARD_X = 96
BOARD_Y = 99
CARD_PAD = 34
CARD_X = BOARD_X - CARD_PAD
CARD_Y = BOARD_Y - CARD_PAD
CARD_W = BOARD_SIZE + CARD_PAD * 2
CARD_H = BOARD_SIZE + CARD_PAD * 2


def deterministic_wave(seed: int, t: float) -> float:
  """Deterministic smooth pseudo-noise for hand-drawn pen wobble."""
  return (
      math.sin(seed * 1.7 + t * 5.2) * 0.55
      + math.cos(seed * 3.1 + t * 11.4) * 0.30
      + math.sin(seed * 5.3 + t * 17.0) * 0.15
  )


def hand_drawn_line_path(
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    seed: int,
    amp: float = 1.6,
    segments: int = 8,
) -> str:
  """Builds a deterministic slightly wobbly quadratic SVG path."""
  dx = x1 - x0
  dy = y1 - y0
  length = math.hypot(dx, dy) or 1.0
  nx = -dy / length
  ny = dx / length
  pts = []
  for i in range(segments + 1):
    t = i / segments
    taper = math.sin(t * math.pi)
    offset = deterministic_wave(seed, t) * amp * (0.25 + 0.75 * taper)
    pts.append((x0 + dx * t + nx * offset, y0 + dy * t + ny * offset))
  cmds = [f'M {pts[0][0]:.1f} {pts[0][1]:.1f}']
  for i in range(1, len(pts) - 1):
    mx = (pts[i][0] + pts[i + 1][0]) * 0.5
    my = (pts[i][1] + pts[i + 1][1]) * 0.5
    cmds.append(f'Q {pts[i][0]:.1f} {pts[i][1]:.1f} {mx:.1f} {my:.1f}')
  cmds.append(f'L {pts[-1][0]:.1f} {pts[-1][1]:.1f}')
  return ' '.join(cmds)


def hand_drawn_circle_path(
    cx: float,
    cy: float,
    r: float,
    seed: int,
    amp: float = 1.15,
    steps: int = 24,
) -> str:
  """Builds a closed organic pen circle path."""
  pts = []
  for i in range(steps):
    angle = (i / steps) * math.tau
    wobble = deterministic_wave(seed, i / steps) * amp
    rr = r + wobble
    pts.append((cx + math.cos(angle) * rr, cy + math.sin(angle) * rr))
  cmds = []
  for i in range(steps):
    p0 = pts[i]
    p1 = pts[(i + 1) % steps]
    mx = (p0[0] + p1[0]) * 0.5
    my = (p0[1] + p1[1]) * 0.5
    if i == 0:
      prev = pts[-1]
      sx = (prev[0] + p0[0]) * 0.5
      sy = (prev[1] + p0[1]) * 0.5
      cmds.append(f'M {sx:.1f} {sy:.1f}')
    cmds.append(f'Q {p0[0]:.1f} {p0[1]:.1f} {mx:.1f} {my:.1f}')
  cmds.append('Z')
  return ' '.join(cmds)


def cell_center(row: int, col: int) -> tuple[float, float]:
  return (BOARD_X + (col + 0.5) * CELL, BOARD_Y + (row + 0.5) * CELL)


parts: list[str] = [
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
    f'width="{width}" height="{height}" fill="none">',
    f'  <rect x="0" y="0" width="{width}" height="{height}" fill="{paper_hex}" />',
]

# Subtle notebook background faint graph ruling across full card.
parts.append('  <g opacity="0.16">')
for gx in range(36, width, 36):
  parts.append(
      f'    <line x1="{gx}" y1="0" x2="{gx}" y2="{height}" '
      f'stroke="{GRID_INK}" stroke-opacity="1" stroke-width="1" />'
  )
for gy in range(36, height, 36):
  parts.append(
      f'    <line x1="0" y1="{gy}" x2="{width}" y2="{gy}" '
      f'stroke="{GRID_INK}" stroke-opacity="1" stroke-width="1" />'
  )
parts.append('  </g>')

# Hand-drawn notebook sheet frame around the 6x6 board on the left.
parts.append(
    f'  <rect x="{CARD_X + 7}" y="{CARD_Y + 8}" width="{CARD_W}" height="{CARD_H}" '
    f'rx="24" fill="{SHADOW_INK}" fill-opacity="0.18" />'
)
parts.append(
    f'  <rect x="{CARD_X}" y="{CARD_Y}" width="{CARD_W}" height="{CARD_H}" '
    f'rx="24" fill="{paper_hex}" stroke="{UI_INK}" stroke-opacity="0.55" '
    'stroke-width="2.5" />'
)

# Subtle dashed outer torus border indicating wrap-around edges.
parts.append(
    f'  <rect x="{BOARD_X}" y="{BOARD_Y}" width="{BOARD_SIZE}" height="{BOARD_SIZE}" '
    f'stroke="{GRID_INK}" stroke-opacity="0.34" stroke-width="1.8" '
    'stroke-dasharray="7 7" rx="3" />'
)

# 5 interior vertical and 5 interior horizontal hand-drawn blue grid lines.
overhang = 8
for i in range(1, GRID_N):
  vx = BOARD_X + i * CELL
  d_v = hand_drawn_line_path(
      vx, BOARD_Y - overhang, vx, BOARD_Y + BOARD_SIZE + overhang, seed=100 + i, amp=1.5
  )
  parts.append(
      f'  <path d="{d_v}" stroke="{GRID_INK}" stroke-opacity="0.92" '
      'stroke-width="2.4" stroke-linecap="round" />'
  )
  hy = BOARD_Y + i * CELL
  d_h = hand_drawn_line_path(
      BOARD_X - overhang, hy, BOARD_X + BOARD_SIZE + overhang, hy, seed=200 + i, amp=1.5
  )
  parts.append(
      f'  <path d="{d_h}" stroke="{GRID_INK}" stroke-opacity="0.92" '
      'stroke-width="2.4" stroke-linecap="round" />'
  )

# V4-legal red walls (max 2 walls per cell, biconnected, plus 2 mirrored torus
# wrap walls rendered on both opposite board edges).
walls: list[tuple[int, int, str]] = [
    (0, 1, 'RIGHT'),
    (1, 1, 'TOP'),
    (1, 3, 'RIGHT'),
    (2, 2, 'TOP'),
    (2, 4, 'RIGHT'),
    (3, 0, 'TOP'),
    (3, 2, 'RIGHT'),
    (4, 1, 'TOP'),
    (4, 3, 'RIGHT'),
    (5, 2, 'TOP'),
    # Outer torus wrap walls (mirrored onto opposite border below).
    (0, 4, 'TOP'),
    (1, 5, 'RIGHT'),
]

wall_inset = 5
for idx, (row, col, side) in enumerate(walls):
  segments: list[tuple[float, float, float, float]] = []
  if side == 'TOP':
    y = BOARD_Y + row * CELL
    x0 = BOARD_X + col * CELL + wall_inset
    x1 = BOARD_X + (col + 1) * CELL - wall_inset
    segments.append((x0, y, x1, y))
    if row == 0:
      y_mirror = BOARD_Y + BOARD_SIZE
      segments.append((x0, y_mirror, x1, y_mirror))
  else:
    x = BOARD_X + (col + 1) * CELL
    y0 = BOARD_Y + row * CELL + wall_inset
    y1 = BOARD_Y + (row + 1) * CELL - wall_inset
    segments.append((x, y0, x, y1))
    if col == GRID_N - 1:
      x_mirror = BOARD_X
      segments.append((x_mirror, y0, x_mirror, y1))

  for seg_i, (sx0, sy0, sx1, sy1) in enumerate(segments):
    seed_base = 400 + idx * 17 + seg_i * 7
    p_main = hand_drawn_line_path(sx0, sy0, sx1, sy1, seed=seed_base, amp=1.35, segments=6)
    p_retrace = hand_drawn_line_path(
        sx0 + 0.6, sy0 - 0.5, sx1 - 0.4, sy1 + 0.5, seed=seed_base + 3, amp=1.1, segments=6
    )
    parts.append(
        f'  <path d="{p_main}" stroke="{WALL_INK}" stroke-opacity="1" '
        'stroke-width="6.2" stroke-linecap="round" />'
    )
    parts.append(
        f'  <path d="{p_retrace}" stroke="{WALL_INK}" stroke-opacity="0.45" '
        'stroke-width="3.2" stroke-linecap="round" />'
    )

# Numbered countdown trail: 4 -> 3 -> 2 -> 1 (bold active head at (3, 2)).
trail: list[tuple[int, int, str, bool]] = [
    (1, 1, '4', False),
    (2, 1, '3', False),
    (2, 2, '2', False),
    (3, 2, '1', True),
]

for idx, (row, col, num, is_head) in enumerate(trail):
  cx, cy = cell_center(row, col)
  radius = 24.5 if is_head else 23.0
  ink = HEAD_INK if is_head else TAIL_INK
  stroke_w = '3.6' if is_head else '2.7'
  c_main = hand_drawn_circle_path(cx, cy, radius, seed=700 + idx * 13, amp=1.1)
  c_retrace = hand_drawn_circle_path(
      cx + 0.4, cy - 0.3, radius - 0.5, seed=750 + idx * 13, amp=0.9
  )
  if is_head:
    parts.append(
        f'  <path d="{c_main}" fill="{HEAD_TINT}" fill-opacity="0.11" '
        f'stroke="{ink}" stroke-opacity="1" stroke-width="{stroke_w}" '
        'stroke-linecap="round" stroke-linejoin="round" />'
    )
  else:
    parts.append(
        f'  <path d="{c_main}" fill="{paper_hex}" fill-opacity="0.88" '
        f'stroke="{ink}" stroke-opacity="0.92" stroke-width="{stroke_w}" '
        'stroke-linecap="round" stroke-linejoin="round" />'
    )
  parts.append(
      f'  <path d="{c_retrace}" stroke="{ink}" stroke-opacity="0.38" '
      'stroke-width="1.5" stroke-linecap="round" />'
  )
  parts.append(
      f'  <text x="{cx:.1f}" y="{cy + 9.5:.1f}" text-anchor="middle" '
      f'fill="{ink}" fill-opacity="1" '
      'font-family="\'Avenir Next\', \'Segoe UI\', \'Roboto\', \'DejaVu Sans\', sans-serif" '
      f'font-size="27" font-weight="{"700" if is_head else "600"}">{num}</text>'
  )

# Capturable green target with red '+' glyph at (4, 2) right below active head '1'.
tx, ty = cell_center(4, 2)
t_ring_1 = hand_drawn_circle_path(tx, ty, 24.0, seed=901, amp=1.2)
t_ring_2 = hand_drawn_circle_path(tx - 0.4, ty + 0.4, 23.3, seed=909, amp=1.0)
plus_h = hand_drawn_line_path(tx - 10.5, ty, tx + 10.5, ty, seed=920, amp=0.9, segments=4)
plus_v = hand_drawn_line_path(tx, ty - 10.5, tx, ty + 10.5, seed=930, amp=0.9, segments=4)
parts.extend([
    f'  <path d="{t_ring_1}" fill="{TARGET_INK}" fill-opacity="0.08" '
    f'stroke="{TARGET_INK}" stroke-opacity="1" stroke-width="3.6" '
    'stroke-linecap="round" stroke-linejoin="round" />',
    f'  <path d="{t_ring_2}" stroke="{TARGET_INK}" stroke-opacity="0.45" '
    'stroke-width="1.8" stroke-linecap="round" />',
    f'  <path d="{plus_h}" stroke="{WALL_INK}" stroke-opacity="1" '
    'stroke-width="3.8" stroke-linecap="round" />',
    f'  <path d="{plus_v}" stroke="{WALL_INK}" stroke-opacity="1" '
    'stroke-width="3.8" stroke-linecap="round" />',
])

# Right column: brand title, subtitle, notebook divider, and core mechanic cues.
TEXT_X = 626
FONT_STACK = "'Avenir Next', 'Segoe UI', 'Roboto', 'DejaVu Sans', sans-serif"

# Accent pill badge above title.
parts.extend([
    f'  <rect x="{TEXT_X}" y="138" width="218" height="36" rx="18" '
    f'fill="{TARGET_INK}" fill-opacity="0.10" '
    f'stroke="{TARGET_INK}" stroke-opacity="0.55" stroke-width="1.8" />',
    f'  <text x="{TEXT_X + 109}" y="162" text-anchor="middle" '
    f'fill="{TARGET_INK}" fill-opacity="1" font-family="{FONT_STACK}" '
    'font-size="16" font-weight="700" letter-spacing="1.2">FREE BROWSER GAME</text>',
])

# Main brand title & required subtitle.
parts.extend([
    f'  <text x="{TEXT_X}" y="252" fill="{HEAD_INK}" fill-opacity="1" '
    f'font-family="{FONT_STACK}" font-size="68" font-weight="800" '
    'letter-spacing="-1.0">Walls and Tails</text>',
    f'  <text x="{TEXT_X}" y="304" fill="{UI_INK_DEEP}" fill-opacity="1" '
    f'font-family="{FONT_STACK}" font-size="29" font-weight="600">'
    '6×6 Torus Puzzle · Reverse Snake</text>',
])

# Hand-drawn notebook divider under subtitle.
divider = hand_drawn_line_path(TEXT_X, 342, 1120, 342, seed=1100, amp=1.6, segments=10)
parts.append(
    f'  <path d="{divider}" stroke="{GRID_INK}" stroke-opacity="0.65" '
    'stroke-width="2.5" stroke-linecap="round" />'
)

# Three crisp hand-drawn legend items for instant visual comprehension.
legend_y = [398, 456, 514]
# 1) Countdown tail icon + label
ly0 = legend_y[0]
ic0 = hand_drawn_circle_path(TEXT_X + 18, ly0 - 7, 14.5, seed=1201, amp=0.7)
parts.extend([
    f'  <path d="{ic0}" fill="{HEAD_TINT}" fill-opacity="0.10" '
    f'stroke="{HEAD_INK}" stroke-opacity="1" stroke-width="2.4" />',
    f'  <text x="{TEXT_X + 18}" y="{ly0 - 1}" text-anchor="middle" '
    f'fill="{HEAD_INK}" fill-opacity="1" font-family="{FONT_STACK}" '
    'font-size="16" font-weight="700">1</text>',
    f'  <text x="{TEXT_X + 48}" y="{ly0}" fill="{TAIL_INK}" fill-opacity="1" '
    f'font-family="{FONT_STACK}" font-size="23" font-weight="500">'
    'Every step leaves a blocking tail</text>',
])

# 2) Red wall icon + label
ly1 = legend_y[1]
w_icon = hand_drawn_line_path(
    TEXT_X + 18, ly1 - 22, TEXT_X + 18, ly1 + 8, seed=1211, amp=0.8, segments=4
)
parts.extend([
    f'  <path d="{w_icon}" stroke="{WALL_INK}" stroke-opacity="1" '
    'stroke-width="5.2" stroke-linecap="round" />',
    f'  <text x="{TEXT_X + 48}" y="{ly1}" fill="{TAIL_INK}" fill-opacity="1" '
    f'font-family="{FONT_STACK}" font-size="23" font-weight="500">'
    'Walls shift as edges wrap around</text>',
])

# 3) Green target icon + label
ly2 = legend_y[2]
ic2 = hand_drawn_circle_path(TEXT_X + 18, ly2 - 7, 14.5, seed=1221, amp=0.7)
p2h = hand_drawn_line_path(
    TEXT_X + 11.5, ly2 - 7, TEXT_X + 24.5, ly2 - 7, seed=1225, amp=0.5, segments=3
)
p2v = hand_drawn_line_path(
    TEXT_X + 18, ly2 - 13.5, TEXT_X + 18, ly2 - 0.5, seed=1229, amp=0.5, segments=3
)
parts.extend([
    f'  <path d="{ic2}" stroke="{TARGET_INK}" stroke-opacity="1" stroke-width="2.4" />',
    f'  <path d="{p2h}" stroke="{WALL_INK}" stroke-opacity="1" stroke-width="2.4" stroke-linecap="round" />',
    f'  <path d="{p2v}" stroke="{WALL_INK}" stroke-opacity="1" stroke-width="2.4" stroke-linecap="round" />',
    f'  <text x="{TEXT_X + 48}" y="{ly2}" fill="{TAIL_INK}" fill-opacity="1" '
    f'font-family="{FONT_STACK}" font-size="23" font-weight="500">'
    'Capture targets · Works offline</text>',
])

parts.append('</svg>')
out_path.write_text('\n'.join(parts) + '\n', encoding='utf-8')
PY
}

rasterize_svg() {
  local svg_path="$1"
  local raw_png="$2"

  case "${RASTERIZER}" in
    rsvg-convert)
      rsvg-convert -w "${OG_WIDTH}" -h "${OG_HEIGHT}" "${svg_path}" -o "${raw_png}"
      ;;
    resvg)
      resvg -w "${OG_WIDTH}" -h "${OG_HEIGHT}" "${svg_path}" -o "${raw_png}"
      ;;
    google-chrome|chromium|chromium-browser)
      local html_path="${TMP_DIR}/render_og.html"
      local input_svg="${TMP_DIR}/og-card.svg"
      local full_png="${raw_png%.png}-full.png"
      local chrome_log="${TMP_DIR}/chrome.log"
      local win_w="${OG_WIDTH}"
      local win_h=$(( OG_HEIGHT + 200 ))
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
        width: ${OG_WIDTH}px;
        height: ${OG_HEIGHT}px;
        background: ${PAPER_HEX};
        overflow: hidden;
      }
      img {
        display: block;
        width: ${OG_WIDTH}px;
        height: ${OG_HEIGHT}px;
      }
    </style>
  </head>
  <body>
    <img src="./og-card.svg" alt="" />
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
        --window-size="${win_w},${win_h}" \
        --screenshot="${full_png}" \
        "${html_uri}" >"${chrome_log}" 2>&1 || [[ ! -s "${full_png}" ]]; then
        echo "ERROR: ${RASTERIZER} failed to rasterize ${svg_path} (${OG_WIDTH}x${OG_HEIGHT}):" >&2
        cat "${chrome_log}" >&2 || true
        exit 1
      fi
      magick "${full_png}" -crop "${OG_WIDTH}x${OG_HEIGHT}+0+0" +repage "${raw_png}"
      ;;
  esac
}

SVG_PATH="${TMP_DIR}/og-image.svg"
RAW_PNG="${TMP_DIR}/og-image-raw.png"

build_og_svg "${SVG_PATH}"
echo "Rasterizing ${OG_WIDTH}x${OG_HEIGHT} Open Graph share card with ${RASTERIZER}..."
rasterize_svg "${SVG_PATH}" "${RAW_PNG}"

mkdir -p "$(dirname "${OUT_PNG}")"
magick "${RAW_PNG}" \
  -background "${PAPER_HEX}" \
  -alpha remove \
  -alpha off \
  -strip \
  -define png:exclude-chunk=date,time \
  "PNG24:${OUT_PNG}"

echo "Generated deterministic ${OG_WIDTH}x${OG_HEIGHT} PNG24 share card at ${OUT_PNG}."
