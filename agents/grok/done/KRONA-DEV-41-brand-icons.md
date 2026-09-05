# Report KRONA-DEV-41
Branch grok/krona-dev-41-brand-icons
Cream: gold mask, reject cream/taupe, dilate, CC, 7% pad.
Edges: dirty brush fringe; plate removed. See _edge-crop-debug.png.
favicon-16: readable at native size.
Checks: check-docs lint typecheck test build OK.

## Cream plate subtraction detail

Leaves mockup: gold on cream plate+shadow. Corner ~RGB(245,238,224).
Algorithm: gold/bronze mask (warm+chroma); reject cream and taupe shadow;
dilate ~12px; largest CC; AND original + goldScore fringe; fit 1024 @ 7% pad.
Tree: dark chroma-key to 512 for on-dark/on-light; monochrome graphite silhouette.

## Edge quality (honest)

Zoomed crop: assets/brand/web/_edge-crop-debug.png (nearest x4 on dark).
Cream plate removed. Brush ring edges NOT perfectly clean (stair-step + dirty
semi pixels on bristles; slight dark fringe from baked-in shadow). Acceptable
for raster icons; not a final designer master.

## favicon-16.png

Native-size Read: silhouette readable (ring + leaf cluster, not mush).

## Checks

check-docs OK; lint OK; typecheck OK; test OK (426); build OK; rebuild sha stable.

## Not done / Questions

No Forgejo PR; no apps/** wiring; no SVG redraw.
1) Need leaves source without plate? 2) Keep _edge-crop-debug.png?
