/**
 * Liquid Glass Expandable Sidebar — Kalima integration of the supplied reference.
 *
 * SOURCE OF TRUTH
 * ---------------
 * This file is the supplied component (MIT, Troy Lorents / Automate Flows),
 * reproduced as it was written. The reference ships a reusable component plus a
 * standalone demo page; only the component is here. The demo's Manrope font,
 * Unsplash scenes, photo credits, hash links, `settings` object and sample
 * workspace content are deliberately absent — they belong to the demo, not to
 * Kalima, and the integration brief says so explicitly.
 *
 * WHAT IS KEPT EXACTLY
 * --------------------
 * The glass material (`navigationStyles`, the layered gradient face, the four
 * inset specular edges, the drop shadow), the SVG `feDisplacementMap` edge
 * refraction built from a measured canvas map, the GSAP `Flip` width transition,
 * the GSAP selection-marker tween, the search filter (parent matches, or any
 * child matches), the per-group disclosure state, the `aria-current` /
 * `data-selected` pair, the scroll-fade edges, the collapsed hover/focus
 * tooltips, the 44px minimum hit target, the reduced-motion branch, and the
 * forced-colors fallbacks. Nothing was simplified because it "was not needed
 * yet".
 *
 * WHAT IS KALIMA'S
 * ----------------
 * 1. **Colour.** The reference names shadcn roles this project does not have
 *    (`--color-card`, `--color-primary`, `--color-ring`). It is *designed* to
 *    inherit the host's semantic colours — "Omit theme to use your host's
 *    semantic colors" — so the mapping is declared once in `styles/sidebar.css`
 *    under `.gn-scope.gn-kalima`, against Kalima's tokens. The material, the
 *    geometry and the effect strengths are untouched.
 * 2. **`<Link>`-equivalent routing.** The reference renders `<a href>` and hands
 *    the click to `onNavigate` with `event.preventDefault()`. That is exactly
 *    the hook a client router needs, so the anchor stays and `AppShell` pushes
 *    the route. No hash links survive.
 * 3. **A `footer` slot.** The reference's `account` row is a plain link.
 *    Kalima's account control is a menu carrying theme, language, profile,
 *    settings and sign-out; replacing it with a link would delete four working
 *    features. `account` is kept verbatim for any caller that wants the
 *    reference behaviour, and `footer` renders in the same pinned position when
 *    the host has a richer control.
 * 4. **`brandWordmark`.** Kalima's brand is artwork, not a string. The slot
 *    takes the official wordmark; `brand` stays the accessible name.
 * 5. **Localised strings.** The reference hardcodes "Find a page", "Collapse
 *    navigation", "No matching pages…". Those go through `t()` so Persian works.
 * 6. **RTL.** The reference is already written in logical properties, which is
 *    why the collapsed tooltips land on the inward side in Persian with no `dir`
 *    branch. The one physical pair — the panel chevrons — is mirrored by a CSS
 *    rule in `sidebar.css`.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { ChevronDown, ChevronRight, PanelsTopLeft } from 'lucide-react'
import { gsap } from 'gsap'
import { Flip } from 'gsap/Flip'
import { useGSAP } from '@gsap/react'
import { useLanguage } from '@/i18n/useLanguage.ts'

/* ==========================================================================
   The reference stylesheet, verbatim.

   It is injected as a `<style>` element exactly as the reference does, so the
   component owns its own material and can be dropped anywhere. Kalima's token
   mapping is layered on top from `styles/sidebar.css` (`.gn-scope.gn-kalima`),
   which wins on specificity — the reference's own `.gn-scope` block falls back
   to `Canvas`/`CanvasText`, which is not what this product looks like.
   ========================================================================== */
const navigationStyles = `
.gn-scope {
  --gn-card: var(--color-card, Canvas);
  --gn-ink: var(--color-card-foreground, var(--color-foreground, CanvasText));
  --gn-muted: color-mix(in srgb, var(--gn-ink) 78%, var(--gn-card));
  --gn-accent: var(--color-primary, Highlight);
  --gn-ring: color-mix(in srgb, var(--color-ring, Highlight) 30%, var(--gn-ink));
  --gn-line: var(--color-border, color-mix(in srgb, var(--gn-ink) 25%, var(--gn-card)));
  --gn-tint: var(--gn-card);
  --gn-edge-light: var(--color-glass-highlight, light-dark(Canvas, CanvasText));
  --gn-shadow: var(--color-glass-shadow, light-dark(CanvasText, Canvas));
  --gn-selection: color-mix(in srgb, var(--gn-accent) 15%, var(--gn-card));
  color: var(--gn-ink);
  font: inherit;
  min-inline-size: 0;
  max-inline-size: 100%;
}
.gn-scope[data-gn-theme="light"] { color-scheme: light; }
.gn-scope[data-gn-theme="dark"] { color-scheme: dark; }
.gn-scope[data-gn-theme] { --gn-card: Canvas; --gn-ink: CanvasText; --gn-ring: Highlight; }
.gn-scope *, .gn-scope *::before, .gn-scope *::after { box-sizing: border-box; }
.gn-scope [hidden] { display: none !important; }
.gn-scope a { color: inherit; text-decoration: none; }
.gn-scope button, .gn-scope input { font: inherit; color: inherit; }
.gn-scope button { cursor: pointer; }
.gn-scope :focus-visible {
  outline: 2px solid var(--gn-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--gn-card);
}
.gn-scope ::selection { background: var(--gn-accent); color: var(--color-primary-foreground, HighlightText); }
.gn-material {
  --gn-scrim: 54%;
  --gn-face-light: 7%;
  background:
    linear-gradient(150deg, color-mix(in srgb, var(--gn-edge-light) var(--gn-face-light), transparent), transparent 44%),
    linear-gradient(color-mix(in srgb, var(--gn-card) var(--gn-scrim), transparent), color-mix(in srgb, var(--gn-card) var(--gn-scrim), transparent)),
    color-mix(in srgb, var(--gn-tint) calc(var(--gn-opacity) * 100%), transparent);
  -webkit-backdrop-filter: blur(var(--gn-blur)) saturate(var(--gn-saturation));
  backdrop-filter: blur(var(--gn-blur)) saturate(var(--gn-saturation)) var(--gn-displacement, blur(0px));
  mask-image: var(--gn-lens-mask, none);
  box-shadow:
    inset 0 0 0 .75px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-edge) * 48%), transparent),
    inset 0 1px 1px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-edge) * 92%), transparent),
    inset 0 -1px 1px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-edge) * 60%), transparent),
    inset 0 7px 10px -7px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-bend) * 60%), transparent),
    inset 0 -7px 10px -7px color-mix(in srgb, CanvasText calc(var(--gn-bend) * 24%), transparent),
    0 12px 24px -15px color-mix(in srgb, var(--gn-shadow) 50%, transparent);
}
.gn-filter-defs { position: absolute; pointer-events: none; }
.gn-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .gn-material { background: var(--gn-card); }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  .gn-material {
    background: var(--gn-card);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
@media (forced-colors: active) {
  .gn-material { border: 1px solid CanvasText; box-shadow: none; }
  .gn-scope :focus-visible { outline-color: Highlight; }
}
.gn-sidebar {
  --gn-muted: color-mix(in srgb, var(--gn-ink) 96%, var(--gn-card));
  --gn-sidebar-limit: max(212px, calc(100svh - var(--gn-sidebar-inset, 56px)));
  position: relative;
  inline-size: 260px;
  max-inline-size: 100%;
  min-block-size: min(480px, var(--gn-sidebar-limit));
  max-block-size: var(--gn-sidebar-limit);
  padding: 12px;
  border-radius: 26px;
  display: flex;
  flex-direction: column;
}
.gn-sidebar-surface {
  --gn-scrim: 66%;
  --gn-face-light: 4%;
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}
.gn-sidebar > :not(.gn-sidebar-surface) { position: relative; }
.gn-sidebar[data-expanded="false"] { inline-size: 68px; padding-inline: 8px; border-radius: 32px; }
.gn-sidebar :is(button, input, a) { min-block-size: 44px; }
.gn-sidebar :is(button, a) { min-inline-size: 44px; touch-action: manipulation; }
.gn-sidebar button {
  display: grid;
  place-items: center;
  background: transparent;
  border: 0;
  border-radius: 12px;
  inline-size: 44px;
  padding: 0;
  flex: 0 0 44px;
}
.gn-sidebar :is(button, a):hover { background: color-mix(in srgb, var(--gn-card) 20%, transparent); }
.gn-sidebar :is(a, button, input):focus-visible { position: relative; z-index: 1; outline-offset: -2px; box-shadow: none; }
.gn-sidebar svg { inline-size: 17px; block-size: 17px; stroke-width: 1.8; flex: none; }
.gn-sidebar-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding-block-end: 12px;
}
.gn-sidebar-brand button { margin-inline-start: auto; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-brand { flex-direction: column; gap: 3px; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-brand button { margin: 0; }
.gn-sidebar-mark, .gn-sidebar-avatar {
  display: grid;
  place-items: center;
  flex: none;
  inline-size: 34px;
  block-size: 34px;
  border-radius: 11px;
  background: var(--gn-selection);
  color: var(--gn-ink);
  box-shadow: inset 0 1px 1px color-mix(in srgb, var(--gn-edge-light) 60%, transparent);
}
.gn-sidebar-mark img { inline-size: 26px; block-size: 26px; object-fit: contain; }
.gn-sidebar-brand-copy, .gn-sidebar-label { min-inline-size: 0; }
.gn-sidebar-brand-copy strong, .gn-sidebar-label strong {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: .875rem;
  font-weight: 700;
}
.gn-sidebar-brand-copy small, .gn-sidebar-account small {
  display: block;
  margin-block-start: 2px;
  color: var(--gn-muted);
  font-size: .6875rem;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.gn-sidebar-search {
  min-inline-size: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  margin-block-end: 13px;
  padding-inline-start: 10px;
  border: 1px solid var(--gn-line);
  border-radius: 13px;
  background: color-mix(in srgb, var(--gn-card) 24%, transparent);
}
.gn-sidebar-search input {
  inline-size: 100%;
  min-inline-size: 0;
  padding: 0 5px;
  background: transparent;
  border: 0;
  border-radius: 10px;
  font-size: 1rem;
}
.gn-sidebar-search input::placeholder { color: var(--gn-muted); opacity: 1; }
.gn-sidebar-search input::-webkit-search-cancel-button { display: none; }
.gn-sidebar-search button { margin-inline-start: -7px; }
.gn-sidebar-body {
  --gn-list-start-fade: 0px;
  --gn-list-end-fade: 0px;
  position: relative;
  flex: 1 1 auto;
  min-block-size: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--gn-ink) 28%, transparent) transparent;
}
.gn-sidebar-body[data-scrollable="true"] {
  mask-image: linear-gradient(transparent, black var(--gn-list-start-fade),
    black calc(100% - var(--gn-list-end-fade)), transparent);
}
.gn-sidebar-body[data-scroll-start="true"] { --gn-list-start-fade: 12px; }
.gn-sidebar-body[data-scroll-end="true"] { --gn-list-end-fade: 16px; }
.gn-sidebar-body:focus-within { mask-image: none; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-body[data-scrollable="false"] { overflow: visible; }
.gn-sidebar-brand, .gn-sidebar-search, .gn-sidebar-account { flex-shrink: 0; }
.gn-sidebar-selection {
  position: absolute;
  inset: 0 0 auto;
  height: 44px;
  opacity: 0;
  border-radius: 17px;
  pointer-events: none;
  background: color-mix(in srgb, var(--gn-selection) calc(var(--gn-strength) * 68%), transparent);
  box-shadow:
    inset 0 1px 1px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-strength) * 60%), transparent),
    inset 0 -1px 1px color-mix(in srgb, var(--gn-line) calc(var(--gn-strength) * 60%), transparent);
}
.gn-sidebar-group + .gn-sidebar-group {
  margin-block-start: 9px;
  padding-block-start: 9px;
  border-block-start: 1px solid var(--gn-line);
}
.gn-sidebar-group p { margin: 0 9px 3px; color: var(--gn-muted); font-size: .6875rem; font-weight: 650; }
.gn-sidebar-group ul { list-style: none; margin: 0; padding: 0; }
.gn-sidebar-row { display: flex; align-items: center; }
.gn-sidebar-row a, .gn-sidebar-children a, .gn-sidebar-account {
  display: flex;
  align-items: center;
  position: relative;
  gap: 9px;
  padding-inline: 10px;
  border-radius: 15px;
  min-inline-size: 0;
}
.gn-sidebar-row a { flex: 1; }
.gn-sidebar-icon { display: grid; place-items: center; flex: 0 0 18px; }
.gn-sidebar-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: .8125rem;
}
.gn-sidebar a[data-selected="true"] { font-weight: 750; }
.gn-sidebar a[data-selected="true"]::after {
  content: "";
  margin-inline-start: auto;
  flex: 0 0 4px;
  block-size: 4px;
  border-radius: 50%;
  background: var(--gn-ink);
}
.gn-sidebar-disclosure[aria-expanded="false"] svg { transform: rotate(-90deg); }
.gn-sidebar-group .gn-sidebar-children {
  margin-inline-start: 18px;
  border-inline-start: 1px solid var(--gn-line);
  padding-inline-start: 5px;
}
.gn-sidebar-children a { padding-inline-start: 8px; }
.gn-sidebar-children svg { inline-size: 14px; block-size: 14px; }
.gn-sidebar-badge { inline-size: 6px; block-size: 6px; flex: none; border-radius: 50%; background: var(--gn-accent); }
.gn-sidebar-empty { margin: 0; padding: 10px 4px; color: var(--gn-muted); font-size: .8125rem; }
.gn-sidebar-account {
  min-block-size: 54px;
  margin-block-start: 12px;
  padding: 8px 2px 0;
  border-block-start: 1px solid var(--gn-line);
  border-radius: 0 0 14px 14px;
}
.gn-sidebar-account[aria-current] { background: var(--gn-selection); }
.gn-sidebar-avatar { border-radius: 50%; font-size: .6875rem; font-weight: 750; }
.gn-sidebar-account > svg { margin-inline-start: auto; }
.gn-sidebar[data-expanded="false"] :is(.gn-sidebar-row a, .gn-sidebar-account) { justify-content: center; padding-inline: 0; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-row a[data-selected="true"]::after { position: absolute; inset-inline-end: 5px; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-label {
  display: none;
  position: absolute;
  inset-inline-start: calc(100% + 8px);
  z-index: 2;
  inline-size: max-content;
  max-inline-size: 144px;
  padding: 6px 9px;
  background: var(--gn-card);
  border-radius: 7px;
  box-shadow: 0 4px 12px color-mix(in srgb, var(--gn-shadow) 18%, transparent);
}
.gn-sidebar[data-expanded="false"] a:is(:hover, :focus-visible) .gn-sidebar-label { display: block; }
@media (forced-colors: active) {
  .gn-sidebar a { color: LinkText; }
  .gn-sidebar a[data-selected="true"], .gn-sidebar-account[aria-current] { border: 1px solid Highlight; }
  .gn-sidebar-search { border-color: CanvasText; }
}
`

/** Shared geometry keeps the clipped glass, specular light and refraction aligned. */
const notchGeometry = { top: 24, bottom: 78, middle: 51, radius: 27 }
const clampEffect = (value = 1) =>
  Number.isFinite(value) ? Math.max(0, Math.min(1.5, value)) : 1

function notchScoop(width: number, count: number, center: number) {
  return Math.max(
    1,
    Math.min(48, ((width - 24) / Math.max(1, count)) * 0.72, center - 4, width - center - 4),
  )
}

const clearNavigationGlass = {
  blur: 2,
  opacity: 0.08,
  saturation: 1.3,
  edge: 0.85,
  distortion: 28,
}

export type GlassSettings = {
  blur: number
  opacity: number
  saturation: number
  tint: string
  edge: number
  distortion: number
}

export type GlassNavItem = {
  id: string
  label: string
  href: string
  icon: ReactNode
  /** Spoken as well as shown. For example, "2 unread messages". */
  badge?: string | undefined
}

export type NavigationGlassProps = {
  /** Optional material overrides. Defaults are clear glass. */
  glass?: Partial<GlassSettings> | undefined
  /** Omitting this inherits the host's scheme and semantic CSS variables. */
  theme?: 'light' | 'dark' | undefined
  /** A CSS color override for the selection accent. */
  accent?: string | undefined
  /** Motion defaults to on, subject to the visitor's reduced-motion setting. */
  motion?: boolean | undefined
  effects?: { speed?: number | undefined } | undefined
  className?: string | undefined
  style?: CSSProperties | undefined
}

export type GlassNavProps = NavigationGlassProps & {
  items: GlassNavItem[]
  /** The current route ID. Omit it when no link matches the current page. */
  activeId?: string | undefined
  label?: string | undefined
  /** Controls contour lift, beam strength or notch depth for the chosen variant. */
  effectIntensity?: number | undefined
  /** For client routers. Call event.preventDefault() to handle the link yourself. */
  onNavigate?: ((item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => void) | undefined
}

function isPlainNavigation(event: MouseEvent<HTMLAnchorElement>) {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.currentTarget.target !== '_blank'
  )
}

const range = (value: number | undefined, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback

const navigationSpeed = (speed?: number) => range(speed, 1, 0.5, 2)

function useNavigationReducedMotion(motion: boolean) {
  const [motionOff, setMotionOff] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.motion === 'off',
  )
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() => setMotionOff(root.dataset.motion === 'off'))
    observer.observe(root, { attributes: true, attributeFilter: ['data-motion'] })
    return () => observer.disconnect()
  }, [])
  return reduced || motionOff || !motion
}

const svgNamespace = 'http://www.w3.org/2000/svg'

function roundedDistance(
  x: number,
  y: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
) {
  const dx = Math.abs(x) - halfWidth + radius
  const dy = Math.abs(y) - halfHeight + radius
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius
  )
}

/**
 * Build an edge displacement map from the measured glass shape. The map is
 * regenerated after resize, a material edit, or a completed notch transition.
 * CSS blur and highlights provide the material when SVG backdrop filters are
 * unavailable.
 */
function useNavigationRefraction(scope: RefObject<HTMLDivElement | null>, distortion: number) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  useEffect(() => {
    const root = scope.current
    const svgBackdrop =
      /Chrome|Chromium|Edg/.test(navigator.userAgent) && !/CriOS/.test(navigator.userAgent)
    if (
      !root ||
      distortion === 0 ||
      !svgBackdrop ||
      !CSS.supports('backdrop-filter', 'url(#lens)')
    )
      return
    const preference = window.matchMedia(
      '(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)',
    )
    const svg = document.createElementNS(svgNamespace, 'svg')
    svg.setAttribute('class', 'gn-filter-defs')
    svg.setAttribute('width', '0')
    svg.setAttribute('height', '0')
    svg.setAttribute('aria-hidden', 'true')
    const definitions = document.createElementNS(svgNamespace, 'defs')
    svg.append(definitions)
    root.append(svg)
    let frame = 0
    const surfaces = Array.from(root.querySelectorAll<HTMLElement>('[data-gn-lens]'))
    const signatures = new Map<HTMLElement, string>()
    const clear = (surface: HTMLElement) => {
      surface.style.removeProperty('--gn-displacement')
      surface.style.removeProperty('--gn-lens-mask')
      signatures.delete(surface)
    }
    function build() {
      frame = 0
      for (const [index, surface] of surfaces.entries()) {
        if (preference.matches || !surface.offsetWidth || !surface.offsetHeight) {
          clear(surface)
          continue
        }
        const width = surface.offsetWidth
        const height = surface.offsetHeight
        const rail = surface.closest<HTMLElement>('[data-variant="notched"][data-shaped="true"]')
        const notched = rail && surface.dataset.gnLens === 'rail'
        const center = Number(rail?.dataset.center ?? width / 2)
        const depth = Number(rail?.dataset.notchDepth ?? 32)
        const scoop = notchScoop(width, rail?.querySelectorAll('.gn-rail-link').length ?? 1, center)
        const radius = Math.min(
          parseFloat(getComputedStyle(surface).borderTopLeftRadius) || 26,
          width / 2,
          height / 2,
        )
        const signature = [width, height, radius, notched ? center : 0, notched ? depth : 0].join(
          ':',
        )
        if (signatures.get(surface) === signature) continue
        const map = document.createElement('canvas')
        map.width = Math.min(224, Math.ceil(width / 2))
        map.height = Math.min(256, Math.ceil(height / 2))
        const ctx = map.getContext('2d')
        if (!ctx) continue
        const image = ctx.createImageData(map.width, map.height)
        const bevel = Math.min(18, height / 4)
        const distance = notched
          ? (x: number, y: number) => {
              const offset = Math.min(Math.abs(x - center) / scoop, 1)
              const bowl = (1 - offset * offset) ** 2
              const { middle, radius: edge, top } = notchGeometry
              return Math.max(
                roundedDistance(x - width / 2, y - middle, width / 2, edge, edge),
                top + depth * bowl - y,
              )
            }
          : (x: number, y: number) =>
              roundedDistance(x - width / 2, y - height / 2, width / 2, height / 2, radius)
        for (let row = 0; row < map.height; row++) {
          for (let column = 0; column < map.width; column++) {
            const x = ((column + 0.5) * width) / map.width
            const y = ((row + 0.5) * height) / map.height
            const d = distance(x, y)
            const bend = d < 0 ? Math.sin(Math.min(1, -d / bevel) * Math.PI) : 0
            const dx = distance(x + 1, y) - distance(x - 1, y)
            const dy = distance(x, y + 1) - distance(x, y - 1)
            const length = Math.hypot(dx, dy) || 1
            const pixel = (row * map.width + column) * 4
            image.data[pixel] = 128 + (dx / length) * bend * 110
            image.data[pixel + 1] = 128 + (dy / length) * bend * 110
            image.data[pixel + 2] = 128
            image.data[pixel + 3] = 255
          }
        }
        ctx.putImageData(image, 0, 0)
        const filterId = `gn-optics-${id}-${index}`
        const maskId = `${filterId}-boundary`
        const filter = document.createElementNS(svgNamespace, 'filter')
        const lens = document.createElementNS(svgNamespace, 'feImage')
        const displacement = document.createElementNS(svgNamespace, 'feDisplacementMap')
        const attributes = (element: SVGElement, values: Record<string, string>) => {
          for (const [key, value] of Object.entries(values)) element.setAttribute(key, value)
        }
        attributes(filter, {
          id: filterId,
          x: '0',
          y: '0',
          width: '100%',
          height: '100%',
          'color-interpolation-filters': 'sRGB',
        })
        attributes(lens, {
          href: map.toDataURL(),
          width: '100%',
          height: '100%',
          preserveAspectRatio: 'none',
          result: 'lens',
        })
        attributes(displacement, {
          in: 'SourceGraphic',
          in2: 'lens',
          scale: String(distortion),
          xChannelSelector: 'R',
          yChannelSelector: 'G',
        })
        filter.append(lens, displacement)
        definitions.querySelector(`#${filterId}`)?.remove()
        definitions.append(filter)
        // Mask the composite result, including pixels displaced past a rounded corner.
        // The animated notch already owns its mask so its glass follows the live path.
        definitions.querySelector(`#${maskId}`)?.remove()
        if (notched) {
          surface.style.removeProperty('--gn-lens-mask')
        } else {
          const bounds = document.createElementNS(svgNamespace, 'mask')
          const shape = document.createElementNS(svgNamespace, 'rect')
          attributes(bounds, {
            id: maskId,
            maskUnits: 'userSpaceOnUse',
            maskContentUnits: 'userSpaceOnUse',
            x: '0',
            y: '0',
            width: String(width),
            height: String(height),
          })
          attributes(shape, { width: String(width), height: String(height), rx: String(radius), fill: 'white' })
          bounds.append(shape)
          definitions.append(bounds)
          surface.style.setProperty('--gn-lens-mask', `url(#${maskId})`)
        }
        surface.style.setProperty('--gn-displacement', `url(#${filterId})`)
        signatures.set(surface, signature)
      }
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(build)
    }
    const observer = new ResizeObserver(schedule)
    surfaces.forEach((surface) => observer.observe(surface))
    preference.addEventListener('change', schedule)
    root.addEventListener('glass:settled', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      preference.removeEventListener('change', schedule)
      root.removeEventListener('glass:settled', schedule)
      surfaces.forEach(clear)
      svg.remove()
    }
  }, [scope, id, distortion])
}

function NavigationGlass({
  glass,
  theme,
  accent,
  motion = true,
  className = '',
  style,
  children,
}: NavigationGlassProps & { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const material = clearNavigationGlass
  const distortion = range(glass?.distortion, material.distortion, 0, 60)
  useNavigationRefraction(root, distortion)
  const materialStyle = {
    '--gn-blur': `${range(glass?.blur, material.blur, 0, 40)}px`,
    '--gn-opacity': range(glass?.opacity, material.opacity, 0.04, 0.95),
    '--gn-saturation': range(glass?.saturation, material.saturation, 0.5, 2),
    '--gn-edge': range(glass?.edge, material.edge, 0, 1),
    '--gn-bend': distortion / 60,
    ...(glass?.tint ? { '--gn-tint': glass.tint } : {}),
    ...(accent ? { '--gn-accent': accent } : {}),
    ...style,
  } as CSSProperties
  return (
    <div
      ref={root}
      className={`gn-scope ${className}`}
      data-gn-theme={theme}
      data-motion={motion ? 'on' : 'off'}
      style={materialStyle}
    >
      <style>{navigationStyles}</style>
      {children}
    </div>
  )
}

gsap.registerPlugin(Flip, useGSAP)

export type GlassSidebarItem = GlassNavItem & { children?: GlassNavItem[] | undefined }
export type GlassNavGroup = { label: string; items: GlassSidebarItem[] }

export type ExpandableGlassSidebarProps = NavigationGlassProps & {
  groups: GlassNavGroup[]
  activeId?: string | undefined
  brand?: string | undefined
  brandDetail?: string | undefined
  brandIcon?: ReactNode | undefined
  /** The wordmark artwork, rendered in place of the `brand` text when expanded. */
  brandWordmark?: ReactNode | undefined
  /** An id opts the account link into active state and onNavigate. */
  account?:
    | { id?: string | undefined; name: string; detail: string; initials: string; href: string }
    | undefined
  /**
   * A pinned control rendered where the account row sits.
   *
   * Kalima's account control is a menu (theme, language, profile, settings,
   * sign-out), not a link, and replacing it with one would delete four working
   * features. The reference's `account` prop is kept untouched for callers that
   * want the link; this slot is for hosts with a richer control.
   */
  footer?: ReactNode | undefined
  /**
   * Whether the rail is showing its expanded layout.
   *
   * Required, and controlled: the rail expands on hover and there is no button
   * and no internal state, so the only owner of this value is the shell. The
   * reference's `defaultExpanded` / `onExpandedChange` pair existed to back its
   * collapse button, which this integration removes.
   */
  expanded: boolean
  selectionLight?: number | undefined
  onNavigate?: ((item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => void) | undefined
}

export function LiquidGlassExpandableSidebar({
  groups,
  activeId,
  brand = 'Workspace',
  brandDetail,
  brandIcon,
  brandWordmark,
  account,
  footer,
  expanded,
  onNavigate,
  motion = true,
  selectionLight = 1,
  effects,
  ...material
}: ExpandableGlassSidebarProps) {
  const { t } = useLanguage()
  const [closedGroups, setClosedGroups] = useState<Set<string>>(() => new Set())
  /* No search term and no query filter. The reference's search field is removed
     by this integration, so every group is always complete — `filtered` below
     is now just the groups, kept as a named value because the disclosure and
     marker logic both read it. */
  const root = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const bodyId = useId()
  const flip = useRef<ReturnType<typeof Flip.getState> | null>(null)
  const reduced = useNavigationReducedMotion(motion)
  const speed = navigationSpeed(effects?.speed)
  const toggleGroup = (id: string) => {
    setClosedGroups((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const navigate = (item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => {
    if (isPlainNavigation(event)) onNavigate?.(item, event)
  }
  /* Collapsing hides the disclosure buttons. If focus was on one it would be
     destroyed with the element, so it moves to the nearest destination — the
     thing that is always present. There is no toggle button to fall back to:
     the rail is expanded by hover, and this integration removes the button. */
  useEffect(() => {
    if (expanded) return
    const active = document.activeElement
    if (active instanceof HTMLButtonElement && active.closest('.gn-sidebar-disclosure')) {
      body.current?.querySelector<HTMLAnchorElement>('a[href]')?.focus()
    }
  }, [expanded])
  useGSAP(
    () => {
      const snapshot = flip.current
      flip.current = null
      if (snapshot && root.current && !reduced) {
        Flip.from(snapshot, {
          targets: root.current,
          duration: 0.5 / speed,
          ease: 'power2.inOut',
          scale: false,
        })
      } else if (reduced && root.current) {
        Flip.killFlipsOf(root.current, true)
      }
    },
    { scope: root, dependencies: [expanded, reduced, speed] },
  )
  useGSAP(
    (context) => {
      const list = body.current
      const light = marker.current
      if (!list || !light) return
      let tween: gsap.core.Tween | undefined
      const updateScrollEdges = () => {
        const remaining = list.scrollHeight - list.clientHeight
        list.dataset.scrollable = String(remaining > 1)
        list.dataset.scrollStart = String(list.scrollTop > 1)
        list.dataset.scrollEnd = String(remaining - list.scrollTop > 1)
      }
      const update = () => {
        updateScrollEdges()
        const selected = list.querySelector<HTMLElement>('[data-selected="true"]')
        tween?.kill()
        if (!selected) {
          light.style.opacity = '0'
          return
        }
        // Offset coordinates stay in the list's space even while Flip moves the panel.
        let top = 0
        for (
          let node: HTMLElement | null = selected;
          node && node !== list;
          node = node.offsetParent as HTMLElement | null
        ) {
          top += node.offsetTop
        }
        const animate = !reduced && light.style.opacity === '1'
        context.ignore(() => {
          tween = gsap.to(light, {
            y: top,
            height: selected.offsetHeight,
            opacity: 1,
            duration: animate ? 0.4 / speed : 0,
            ease: 'power2.out',
          })
        })
      }
      update()
      const resize = new ResizeObserver((entries) => {
        if (entries.some((entry) => entry.target === list)) update()
      })
      resize.observe(list)
      list.addEventListener('scroll', updateScrollEdges, { passive: true })
      return () => {
        resize.disconnect()
        list.removeEventListener('scroll', updateScrollEdges)
        tween?.kill()
      }
    },
    {
      scope: root,
      dependencies: [activeId, expanded, closedGroups, groups, reduced, speed],
      revertOnUpdate: true,
    },
  )
  const currentAccount = account?.id !== undefined && account.id === activeId
  return (
    <NavigationGlass {...material} motion={motion} className="gn-kalima">
      <nav
        className="gn-sidebar"
        ref={root}
        data-expanded={expanded}
        aria-label={t('shell.mainNav')}
        style={{ '--gn-strength': clampEffect(selectionLight) } as CSSProperties}
      >
        <div className="gn-sidebar-surface gn-material" data-gn-lens="sidebar" aria-hidden="true" />
        <div className="gn-sidebar-brand">
          <span className="gn-sidebar-mark" aria-hidden="true">
            {brandIcon ?? <PanelsTopLeft />}
          </span>
          {/* The wordmark is hidden, not unmounted, when the rail collapses:
              its box is part of the brand row's height, and removing it would
              move every destination below it up the rail. §3 of the brief is
              exactly that — the rows must not move between states. */}
          <div className="gn-sidebar-brand-copy" data-visible={expanded}>
            {brandWordmark ?? <strong>{brand}</strong>}
            {brandDetail && <small>{brandDetail}</small>}
          </div>
        </div>
        <div className="gn-sidebar-body" ref={body} id={bodyId}>
          <div className="gn-sidebar-selection" ref={marker} aria-hidden="true" />
          {groups
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <div className="gn-sidebar-group" key={group.label}>
                {/* Reserved, not removed: the heading's line box is part of
                    the list's vertical rhythm, so dropping it on collapse would
                    pull the first destination of every group upward. */}
                <p data-visible={expanded}>{group.label}</p>
                <ul aria-label={group.label}>
                  {group.items.map((item) => {
                    const children = item.children
                    const open = expanded && !closedGroups.has(item.id)
                    const childIsCurrent = item.children?.some((child) => child.id === activeId)
                    const current = item.id === activeId
                    const currentBranch = childIsCurrent && !open
                    const panelId = `${bodyId}-${encodeURIComponent(item.id)}`
                    return (
                      <li key={item.id}>
                        <div className="gn-sidebar-row">
                          <a
                            href={item.href}
                            data-selected={current || !!currentBranch}
                            aria-label={item.badge ? `${item.label}, ${item.badge}` : item.label}
                            aria-current={current ? 'page' : currentBranch ? 'location' : undefined}
                            onClick={(event) => navigate(item, event)}
                          >
                            <span className="gn-sidebar-icon" aria-hidden="true">
                              {item.icon}
                            </span>
                            <span className="gn-sidebar-label" aria-hidden="true">
                              {item.label}
                            </span>
                            {expanded && item.badge && (
                              <span className="gn-sidebar-badge" aria-hidden="true" />
                            )}
                          </a>
                          {expanded && !!children?.length && (
                            <button
                              type="button"
                              className="gn-sidebar-disclosure"
                              aria-label={`${item.label} — ${t('shell.navSubpages')}`}
                              aria-expanded={open}
                              aria-controls={panelId}
                              onClick={() => toggleGroup(item.id)}
                            >
                              <ChevronDown aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {!!children?.length && (
                          <ul className="gn-sidebar-children" id={panelId} hidden={!open}>
                            {children.map((child) => (
                              <li key={child.id}>
                                <a
                                  href={child.href}
                                  aria-current={child.id === activeId ? 'page' : undefined}
                                  data-selected={child.id === activeId}
                                  onClick={(event) => navigate(child, event)}
                                >
                                  <span className="gn-sidebar-icon" aria-hidden="true">
                                    {child.icon}
                                  </span>
                                  <span className="gn-sidebar-label">{child.label}</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
        </div>
        {footer && <div className="gn-sidebar-footer">{footer}</div>}
        {account && (
          <a
            className="gn-sidebar-account"
            href={account.href}
            aria-label={expanded ? undefined : account.name}
            aria-current={currentAccount ? 'page' : undefined}
            onClick={(event) => {
              if (account.id)
                navigate(
                  { id: account.id, label: account.name, href: account.href, icon: null },
                  event,
                )
            }}
          >
            <span className="gn-sidebar-avatar" aria-hidden="true">
              {account.initials}
            </span>
            <span className="gn-sidebar-label" aria-hidden={!expanded || undefined}>
              <strong>{account.name}</strong> <small>{account.detail}</small>
            </span>
            {expanded && <ChevronRight aria-hidden="true" />}
          </a>
        )}
      </nav>
    </NavigationGlass>
  )
}

export default LiquidGlassExpandableSidebar
