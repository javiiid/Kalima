# KALIMA — Quality Control Report

**Date:** 2026-12-09  
**Scope:** Standalone brand asset engineering. No application source changes.

## Source inspection

| Reference | Dimensions | PNG color mode | Transparency / profile |
|---|---:|---|---|
| Original full lockup | 1024 × 1024 | 8-bit RGB | Opaque; no embedded ICC or physical-resolution metadata |
| Independent wordmark | 872 × 238 | 8-bit RGBA | All alpha = 255 (opaque); embedded ICC + cICP; 5669 pixels/meter (approximately 144 DPI) |

The cream raster backgrounds are not transparent. Their unmodified originals are preserved in `08-Brand-Guidelines/Source-References/`. The standalone screenshot has an incidental mark above the lettering, excluded from the artwork extraction.

SHA-256:
- Original full lockup: `43a27a960a13b1afd1c9ae072a233c0fc2a2865fc25e35aaadd957756fa1bf83`
- Independent wordmark: `a0ea181cc7772264e07cadde468e2e5f0fd0fce84ad21ea3678352a99b0f691f`

## Checklist

- [x] Original references preserved byte-for-byte; source files not overwritten.
- [x] Black and white masters use identical path geometry.
- [x] True vector SVG and PDF masters; no embedded raster in canonical vector art.
- [x] Transparent logo PNG/WebP exports and opaque JPEGs checked.
- [x] Transparent straight RGB samples are strictly black or white; antialiasing resides in alpha.
- [x] SVG, PDF, PNG, WebP, JPEG, ICO and JSON/XML metadata validity checked.
- [x] Aspect ratios maintained to within raster integer rounding; square variants padded without distortion.
- [x] No background pixels from the cream source in production logo artwork.
- [x] Visual inspection of logo, standalone symbol/wordmark, PDF renders, original-source comparison and favicon sizes.
- [x] iOS catalog files and dimensions checked; Android densities and layer dimensions checked.
- [x] Google Play PNG format, size, color space and alpha checked.
- [x] Favicons and manifest references checked.
- [x] Consistent naming and deliberate convenience duplicates accounted for.
- [x] ZIP archive created with the complete folder tree and checked via CRC/decompression and filename manifest.

## Automated results

- 8 SVG/PDF pairs opened successfully; path-only vector, no embedded raster, PDF and SVG alpha MAE <= 0.0000%.
- Source-mask intersection over union: symbol 98.41%, lockup lettering 99.20%, tagline 94.31%, standalone wordmark 99.38%.
- 167 PNGs decoded, dimensions and alpha checked; black and white raster pairs share identical alpha.
- 40 WebP files decoded and compared to their PNG alpha; exact lossless alpha match.
- 16 JPEGs decoded with opaque backgrounds and expected dimensions. Lossy antialias/compression gray values are normal.
- Both ICO files contain 16, 32, 48 px PNG frames; favicon manifest references exist.
- Both source reference files are byte-for-byte identical to the downloaded originals.
- All 19 SVGs parsed and rendered; no embedded raster elements.
- 96 transparent production PNGs examined at straight-RGBA sample level; exact black/white RGB, including partially transparent edge pixels.
- Revised Android layers: each mark fits within the 66 dp central square and 72 dp circular viewport; light and dark foreground alpha identical across all five densities.
- Google Play: two 512 × 512 32-bit RGBA PNGs, sRGB, opaque alpha, each below 1024 KB.
- Mobile catalog JSON, Android adaptive XML and web manifest syntax verified.

The mask comparison is threshold-based intersection-over-union after background segmentation, not a claim that the original shaded RGB pixels were reproduced. The PDF/SVG render comparison uses alpha mean absolute error.

## Inventory

| Type | Files |
|---|---:|
| ICO | 2 |
| JPG | 16 |
| JSON | 1 |
| MD | 2 |
| PDF | 16 |
| PNG | 167 |
| SVG | 19 |
| WEBMANIFEST | 1 |
| WEBP | 40 |
| XML | 4 |

**268 files inside the archive**: 248 production graphic files, 6 integration configuration files, 10 previews, 2 original references and 2 documentation files. The archive itself is an additional file outside its own content.

There are 74 identical-byte copies in the pre-report inventory. They are intentionally retained in the requested category directories and canonical format folders, and where identical platform dimensions/appearance variants require independently named resources. No temporary build scripts, debug images, caches, or unrelated project files are included.

## Limitations and production-readiness notes

1. The source full lockup is a shaded raster illustration on cream, not an already-flat logo. Smooth fitted Bezier curves retain the visible outer symbol silhouette; the paper strokes are interpreted as solid tapered marks. Internal gradient folds necessarily disappear in a monochrome conversion. A true original vector cannot be recovered byte-for-byte from a raster source.
2. The tagline is traced from a small raster (about 25 pixels tall); some source edge irregularity persists at extreme enlargement. It has not been retyped with a substitute font. Avoid tiny primary lockup placement.
3. Separate wordmark and primary-lockup lettering are visually different. Both are provided; no new recombined lockup was invented.
4. The 16px favicon is recognizable by silhouette; very thin paper details merge because of raster resolution. Prefer 32/48px or SVG.
5. The modern Xcode catalog, Android resources, and Play Store asset specifications were checked structurally and against published developer documentation. Native builds, real-device launcher tests, Icon Composer authoring, and actual store acceptance were not possible on this workstation. For print, CMYK separations and proofing depend on the printing workflow.
6. SVG/PDF vector assets and the validated raster/icon formats constitute a standalone package, not a changed web application.

## Archive verification

The ZIP is located at `KALIMA-Brand-Assets/KALIMA-Brand-Assets.zip`. It includes a named root directory and all package subdirectories. The ZIP is intentionally not recursively included in itself. A final archive test compares the exact relative path inventory and SHA-256 of every decompressed file to its on-disk counterpart.
