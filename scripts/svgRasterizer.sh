#!/usr/bin/env bash
# Shared offline SVG rasterization and deterministic PNG post-processing helper
# sourced by scripts/generatePwaIcons.sh and scripts/generateOgImage.sh.
#
# Supported SVG rasterizers (in preference order):
#   1. rsvg-convert (librsvg)
#   2. resvg
#   3. google-chrome / chromium / chromium-browser (--headless=new, Skia)
#
# Bare ImageMagick MSVG rasterization is intentionally NOT used because
# ImageMagick's internal MSVG renderer drops strokes lacking per-element
# stroke-opacity and produces inferior anti-aliasing. ImageMagick (`magick`)
# is used only for metadata stripping (`-strip`, `-define png:exclude-chunk=date,time`)
# and `PNG24:` opaque flattening.

# Detects the highest-priority supported SVG rasterizer on PATH, or prints empty.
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

# Resolves a supported SVG rasterizer or exits 1 with installation guidance.
require_rasterizer() {
  local detected
  detected="$(detect_rasterizer)"
  if [[ -z "${detected}" ]]; then
    cat >&2 <<'EOF'
ERROR: No supported SVG rasterizer found (tried rsvg-convert, resvg, google-chrome, chromium, chromium-browser).
Refusing to fall back to bare ImageMagick MSVG. Install librsvg, resvg, or Chrome/Chromium.
EOF
    exit 1
  fi
  echo "${detected}"
}

# Rasterizes SVG $1 at width $2 x height $3 into PNG $4 using rasterizer $5.
# Optional arguments: $6 CSS background (default "transparent"), $7 Chrome
# default background RGBA hex (default "00000000"), $8 scratch directory.
rasterize_svg_wh() {
  local svg_path="$1"
  local width="$2"
  local height="$3"
  local raw_png="$4"
  local rasterizer="$5"
  local bg_css="${6:-transparent}"
  local chrome_bg="${7:-00000000}"
  local work_dir="$8"

  case "${rasterizer}" in
    rsvg-convert)
      rsvg-convert -w "${width}" -h "${height}" "${svg_path}" -o "${raw_png}"
      ;;
    resvg)
      resvg -w "${width}" -h "${height}" "${svg_path}" "${raw_png}"
      ;;
    google-chrome|chromium|chromium-browser)
      local html_path="${work_dir}/render_${width}x${height}.html"
      local input_svg="${work_dir}/render_input.svg"
      local full_png="${raw_png%.png}-full.png"
      local chrome_log="${work_dir}/chrome.log"
      local win_w=$(( width > 600 ? width : 600 ))
      local win_h=$(( height + 200 ))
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
        width: ${width}px;
        height: ${height}px;
        background: ${bg_css};
        overflow: hidden;
      }
      img {
        display: block;
        width: ${width}px;
        height: ${height}px;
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
      if ! "${rasterizer}" \
        --headless=new \
        --user-data-dir="${work_dir}/chrome-profile" \
        --disable-gpu \
        --hide-scrollbars \
        --force-device-scale-factor=1 \
        --default-background-color="${chrome_bg}" \
        --window-size="${win_w},${win_h}" \
        --screenshot="${full_png}" \
        "${html_uri}" >"${chrome_log}" 2>&1 || [[ ! -s "${full_png}" ]]; then
        echo "ERROR: ${rasterizer} failed to rasterize ${svg_path} (${width}x${height}):" >&2
        cat "${chrome_log}" >&2 || true
        exit 1
      fi
      magick "${full_png}" -crop "${width}x${height}+0+0" +repage "${raw_png}"
      ;;
    *)
      echo "ERROR: Unsupported SVG rasterizer '${rasterizer}'." >&2
      exit 1
      ;;
  esac
}

# Strips PNG metadata chunks from $1 into $2; flattens opaque PNG24 over $4 when $3=="true".
finalize_png() {
  local raw_png="$1"
  local out_png="$2"
  local opaque="$3"
  local paper_hex="${4:-#faf9f5}"

  if [[ "${opaque}" == "true" ]]; then
    magick "${raw_png}" \
      -background "${paper_hex}" \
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
