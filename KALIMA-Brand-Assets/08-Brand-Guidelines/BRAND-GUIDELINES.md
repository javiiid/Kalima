# KALIMA — Brand Guidelines

**Version:** 1.0 / Monochrome production asset package  
**Prepared:** 2026-12-09

## 1. Brand overview

Kalima is a professional book translation platform. The approved English tagline is **Every Book. Every Language. Nothing Lost.** This package is a source-faithful, flat, monochrome production adaptation, not a new identity concept and not a change to the application's existing brand implementation.

## 2. Official source structure

The supplied 1024 × 1024 lockup contains a book-shaped K symbol, a six-letter KALIMA wordmark and the tagline below it. All three are separable. The supplied 872 × 238 second source contains a different, geometric standalone KALIMA wordmark (notably the unbarred A and split K). Preserve both lettering designs. Do not silently substitute one for the other.

The original full composition is retained in the primary logo. The original source PNGs are preserved byte-for-byte in [Source-References](Source-References/). A separate wordmark is traced from each respective reference. Neither is retyped using a font.

The source symbol contains highlights and shaded page contours. The flat adaptation intentionally eliminates internal shading as required by the two-color brief; smooth curves follow the outer silhouette and the two fading paper strokes are interpreted as solid tapered marks. This is not a pixel-identical recreation of the shaded image.

## 3. Approved color system

| Role | Value | Use |
|---|---|---|
| Black | #000000 / RGB 0, 0, 0 | Light backgrounds |
| White | #FFFFFF / RGB 255, 255, 255 | Dark backgrounds |

There are no additional brand colors, gradients, shadows or outlines in the production artwork. Edge alpha creates antialiasing and may blend visually with backgrounds. JPEG compression and opaque icon resampling can generate intermediate grays; these are not brand colors. The unmodified cream source references are not production assets.

## 4. Logo variations

| Asset | File name prefix | Role |
|---|---|---|
| Primary lockup | kalima-logo-primary | Symbol + source lettering + tagline |
| Symbol | kalima-symbol | Compact logo, icon and favicon |
| Independent wordmark | kalima-wordmark | Typographic signature from supplied second source |
| Extracted lockup wordmark | kalima-primary-lockup-wordmark | Lettering-only version faithful to the primary lockup |

Each form has a matching black and white SVG/PDF master and transparent raster variants. Square symbol canvases are padded rather than stretched. The 1024px original-canvas primary PNGs retain the source's placement and square composition with transparent background.

## 5. Light and dark surfaces

Use black on white or other sufficiently light neutral backgrounds. Use white on black or sufficiently dark neutral backgrounds. Avoid busy imagery and low-contrast surfaces; if placement on a photo is unavoidable, use a plain supporting surface, not a shadow or outline. Use the black/white logo that maintains clear contrast; keep background selection separate from logo artwork.

## 6. Clear space — recommendation, not an original brand rule

Maintain an external clear margin at least 1/8 of the symbol's visible height on all sides of the lockup or symbol. For wordmark-only placement, maintain at least 1/2 of its letter height on every side. The tight SVG/PNG masters intentionally do not bake in this margin; reserve it in the layout. Platform icon canvases include separately specified padding.

## 7. Recommended minimum sizes

These are production recommendations derived from visual inspection, not a previously approved brand standard.

| Form | Screen | Print (starting point) |
|---|---:|---:|
| Primary with tagline | 256 px wide | 55 mm wide |
| Symbol | 32 px tall | 8 mm tall |
| Standalone wordmark | 120 px wide | 30 mm wide |
| Favicon | 16 px square fallback; 32–48 preferred | Not applicable |

Below 256 px, the tagline becomes difficult to read. Prefer the symbol or a wordmark where the whole lockup cannot fit. Do not add a different tagline or redraw tiny details to simulate readability. The symbol is still distinguishable at 16 px, but its thin page details naturally merge.

## 8. Measured aspect ratios

The tight masters are trimmed to their source artwork with a small antialias-safe border. Ratios below are exact master viewBox dimensions, not suggested layout dimensions.

| Master | ViewBox width × height | Width / height |
|---|---:|---:|
| Primary lockup | 519 × 467 | 1.1113 |
| Symbol | 272 × 291 | 0.9347 |
| Independent wordmark | 738 × 104 | 7.0962 |
| Extracted lockup wordmark | 518 × 88 | 5.8864 |
| Original source canvas | 1024 × 1024 | 1.0000 |

Raster exports use the indicated long-edge resolution (512, 1024, 2048, 4096) with the other dimension rounded to the closest whole pixel. Use a single scaling factor. Do not stretch, squeeze, rotate, crop or rearrange the lockup.

## 9. Correct and incorrect usage

**Do:** use official masters; preserve source proportions and negative space; choose the appropriate black/white variant; reserve clear space; use a symbol for compact UI; use the correct master for each distinct wordmark.

**Do not:** recolor, skew, outline, add gradient/shadow/glow, substitute a font, change spacing, remove individual letters, apply arbitrary corner masks, place on illegible backgrounds, or merge the independent wordmark into the existing primary lockup without explicit approval.

## 10. App icon usage

- **iOS:** the `AppIcon.appiconset` is a modern single-size 1024 × 1024 universal iOS asset catalog with Any, Dark and grayscale Tinted variants. Each is opaque RGB PNG. The surrounding `Legacy` folder provides common smaller PNG sizes as optional integration reference only. The system should apply masks; do not pre-round. Icon Composer layering (for newer Xcode workflows) is not included.
- **Android:** choose either the `light/res` or `dark/res` resource tree, not both in one destination. Legacy 48/72/96/144/192 px launcher sizes; adaptive 108/162/216/324/432 px foreground, background and monochrome assets; API 26 and API 33 adaptive definitions. The adaptive symbol occupies approximately 48% of the 108 dp canvas and remains inside the central 66 dp square. The actual outline was also tested against a 72 dp circular viewport.
- **Google Play:** the 512 × 512 square store icon is 32-bit RGBA with alpha uniformly opaque, explicit sRGB and under 1024 KB. Do not add a drop shadow or pre-mask; the store handles that.
- **General:** 1024, 512 and 256 px light/dark opaque square icons, centered with roughly 69% long-axis occupancy.
- **Note:** native Xcode/Android Gradle builds and store submission were not run on this Windows workstation. Integrate and validate in the target application before release.

## 11. Favicon usage

Use `favicon.svg` for current browsers: it defaults to black and responds to dark appearance with white. Use `favicon.ico` for fallback (three frames: 16, 32, 48 px); a white ICO and dedicated white PNG/SVG variants are supplied for known dark backgrounds. Include the 180 px Apple touch icon and 192/512 px web manifest icons. The 512 px maskable manifest icon uses a more conservative central placement. The manifest is a starter asset configuration; merge with real application metadata on integration.

## 12. Raster versus vector

SVG is preferred for scalable interfaces and digital marketing; PDF for print or vector-native workflows. Raster files should be used when the platform requires them. Use a 2× raster export for high-density screens. A 4096px export is a rendering of vector contours, not a recovered higher-resolution photograph of the original source. Both SVG and PDF contain actual vector paths; no image embedded in the masters.

| Format | Best use | Background |
|---|---|---|
| SVG | Websites, scalable graphics, editable master | Transparent |
| PDF | Vector publishing/print | No painted background |
| PNG | Interfaces, presentations, applications | Transparent logo / opaque icon |
| WebP | Lossless, optimized web raster | Transparent logo |
| JPEG | Opaque document/marketing fallback | White or black only |
| ICO | Multi-resolution browser fallback | Transparent |

For print, request a proof for black ink and white knockout as appropriate; no CMYK profile or specialized press color separation was supplied.

## 13. Package navigation

- 01–03: ready-to-use logo variants.
- 04–05: platform-specific icons and favicon assets.
- 06: convenient format-based raster collection.
- 07: canonical path-only SVG/PDF masters. Files repeated from 01–03 are intentional byte-identical convenience copies.
- 08: this guideline and preserved original artwork.
- 09: preview boards and side-by-side source fidelity review.
- QUALITY-CONTROL.md: measurable checks, caveats and validation.

## 14. Platform references

- Apple Developer — [Configuring your app icon using an asset catalog](https://developer.apple.com/documentation/xcode/configuring-your-app-icon).
- Android Developers — [Adaptive icons](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive).
- Android Developers — [Google Play icon design specifications](https://developer.android.com/distribute/google-play/resources/icon-design-specifications).

Platform requirements checked 2026-12-09. Confirm current requirements at application submission.
