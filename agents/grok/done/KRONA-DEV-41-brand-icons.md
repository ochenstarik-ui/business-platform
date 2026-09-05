# Report KRONA-DEV-41 (rework)

Branch: `grok/krona-dev-41-brand-icons`

## Acceptance fix

Previous extraction used «largest connected component» after dilate and dropped
the **center leaf** (separate CC above the stem cross). Rework:

1. Source: `assets/brand/source/logo-leaves-clean.png` (flat cream, no plate/shadow).
2. Gold mask → `keepSignificantComponents` (keep every CC ≥ 3% of largest).
3. Mild dilate only for fringe; never «largest-only».
4. Removed committed `assets/brand/web/_edge-crop-debug.png`. Edge debug is optional
   via `node scripts/build-brand-assets.mjs --debug-edge` → tmp, not assets.

## Connected components — was / became

| Stage | Was (largest-only) | Became |
|---|---|---|
| Gold CCs kept | 1 (largest only) | **4** before dilate (sizes top: 139899, 127933, 35588, 5704) |
| After mild dilate | 1 | 3 (leaf CCs merge with ring where they touch) |
| Gold pixels kept / source gold | ≪1 (center leaf gone) | **309486 / 311038 ≈ 0.995** |

Center leaf confirmed in `logo-mark.png` and `favicon-32.png` (three leaves).

## favicon-16.png

Native-size check: ring + three-leaf silhouette still readable (not mush).

## Edge quality

Clean source removed plate fringe. Brush-stroke ring still has soft semi-pixels
at wispy tips — expected for raster from painterly master, not a vector redraw.

## Checks

- `node scripts/build-brand-assets.mjs` — OK
- `node scripts/check-docs.mjs` — OK (manifest sha256)
- Boundaries: `assets/brand/**`, `scripts/build-brand-assets.mjs`, package.json deps only

## Not done

No Forgejo PR (per CRON-AUTONOMY: published branch + done report + board is enough).
No `apps/**` / `packages/**` wiring.
