# KALIMA — Design System

The official visual and interaction language for Kalima.

**Every Book. Every Language. Nothing Lost.**

This document is an implementation reference, not a mood board. Every token,
duration and component spec below is either (a) already in the codebase, or
(b) explicitly marked as a proposal. Read the status legend before using
anything here.

---

## 0. How to read this document

Every rule carries a status marker:

| Marker | Meaning |
|---|---|
| **`[SHIPPED]`** | Implemented today. Match it. |
| **`[PROPOSED]`** | Approved direction, not yet built. Building it is in scope. |
| **`[BLOCKED]`** | Depends on backend support that does not exist. Do not fake it. |
| **`[OPEN]`** | Unresolved decision. Do not assume an answer. |

The distinction is load-bearing. A design system that presents proposals as
shipped reality causes agents to "restore" features that never existed, and to
assume API shapes that will 404.

---

## 1. Status of existing design documentation

There are **three** design sources in this repo. Know which one you are reading.

| Source | Path | Status |
|---|---|---|
| **This document** | `DESIGN_SYSTEM.md` | Authoritative. Wins all conflicts. |
| React app tokens | `frontend/ui/src/styles/tokens.css` | `[SHIPPED]` — the executable truth for the internal app |
| Public surface palette | `frontend/ui/src/styles/ink.css` | `[SHIPPED]` — the executable truth for landing/auth |
| Legacy design system | `design-system/j-book-translate/` | **`[STALE]` — do not follow** |

### About the legacy system

`design-system/j-book-translate/MASTER.md` and its `pages/*.md` were generated
2026-09-26 and describe a **navy/blue/purple light-first** product
(`--bg: #f4f7fb`, `--blue: #356df6`, `--purple: #7257e8`, Plus Jakarta Sans,
GSAP, Tailwind arbitrary-value overrides, Google Fonts CDN). None of that is
true of the current build:

- The app palette is cream/aqua/blue with an emerald public surface.
- There is no GSAP and no animation library at all.
- Fonts are self-hosted woff2, not Google Fonts CDN.
- There is no `tailwind.config.js`; Tailwind v4 is configured in CSS.

It also references `landing.html` and `app/library/page.py` as source files, both
of which the React port superseded. Treat it as historical. Do not sync it, do
not extend it, do not cite it as precedent, and do not delete it without the
user asking — it is committed history.

**Do not create a fourth design source.** If a rule belongs to the product, it
belongs in this file.

---

## 2. Brand identity

| | |
|---|---|
| **Brand** | KALIMA |
| **Tagline** | Every Book. Every Language. Nothing Lost. |
| **Product category** | Professional book translation platform |
| **Mark** | A document of CJK glyphs becoming typed text on a keyboard — source language in, translation out. Flat fills only; a gradient was tried and dropped. |
| **Mark files** | `frontend/ui/public/brand/kalima-mark-{light,dark}.svg`, mirrored in `app/brand/` |

### Visual personality

Premium · Minimal · Intelligent · Precise · Modern · Literary · Professional ·
Calm but alive.

"Literary" is the one that keeps Kalima from becoming a generic SaaS dashboard:
the product deals in books, and the interface should feel like it respects
prose. That means generous line-height, restrained type, and no cutesy
microcopy.

### The mark

Two SVG files, not one with `currentColor`. The variants are not inversions of
each other — on the light theme the blue is ink and cream is paper; on the dark
theme aqua becomes ink and the document turns pale. A single file cannot express
that. `KalimaMark` in `AppShell.tsx` picks by theme, with `variant="dark"` forced
on the landing page. **Never base64-inline the mark; never re-draw it.**

---

## 3. Colour system

### 3.1 The two-world problem `[OPEN]`

Kalima currently ships **two palettes**, and this is the single most important
thing to understand before touching colour.

**World A — public surfaces** (`.k-landing`, `.k-auth`, defined in `ink.css`).
A fixed ink-and-emerald world regardless of app theme. Emerald `#00C781` is the
accent. This is the brand as approved.

**World B — the application** (`tokens.css`). A cream / aqua / blue system with
light and dark themes, 144 WCAG pairs asserted by test. Emerald appears nowhere.

The brief for this document specifies emerald `#00C781` as the primary accent
and `#090C0B` / `#111715` / `#191F1C` as the surface ramp. Those values exist
only in World A, and even there the surfaces are `#060807` / `#0f1412` /
`#141a17`, not the suggested ones.

**The decision this document makes:** emerald is the canonical brand accent.
World B's blue is the current implementation, not the target. But World B cannot
be repainted by declaration — 144 contrast pairs and 622 audited elements depend
on it, and a blind swap breaks AA.

So: **`[SHIPPED]` World B stays exactly as it is until a migration is
explicitly scheduled.** `[PROPOSED]` the migration below. Any agent asked to
"apply the emerald palette" must run the migration as a task with its own
contrast audit, not sprinkle hex values into components.

### 3.2 World A — public surface tokens `[SHIPPED]`

Defined in `frontend/ui/src/styles/ink.css`, on `:where(.k-landing, .k-auth)`.
Zero-specificity selector by design, so page CSS can always win.

**Ink (surfaces)**

| Token | Value | Use |
|---|---|---|
| `--k-ink` | `#060807` | Page ground |
| `--k-ink-2` | `#090c0a` | Alternate ground |
| `--k-surface` | `#0f1412` | Card |
| `--k-surface-2` | `#141a17` | Raised card |
| `--k-surface-3` | `#1a221e` | Highest panel |

**Hairlines**

| Token | Value |
|---|---|
| `--k-line` | `rgba(230, 242, 235, 0.1)` |
| `--k-line-strong` | `rgba(230, 242, 235, 0.18)` |

**Type**

| Token | Value | Use |
|---|---|---|
| `--k-text` | `#f1f5f2` | Primary |
| `--k-text-soft` | `#c8d0cb` | Secondary |
| `--k-muted` | `#9ba7a0` | Muted |
| `--k-faint` | `#7f8c85` | Faintest legal step |

**Emerald**

| Token | Value | Use |
|---|---|---|
| `--k-emerald` | `#00c781` | **The brand accent** |
| `--k-emerald-bright` | `#43e8ab` | Hover / emphasis |
| `--k-emerald-ink` | `#032117` | Ink **on** emerald |
| `--k-emerald-soft` | `rgba(0, 199, 129, 0.12)` | Tinted fill |
| `--k-emerald-line` | `rgba(0, 199, 129, 0.34)` | Tinted border |

> **`--k-emerald-ink` exists for one reason: never put white on emerald.**
> `#00c781` is a light colour; white on it measures about 2.1:1. This token is
> the only legal text colour on an emerald fill.

**Status**

| Token | Value |
|---|---|
| `--k-warn` | `#e5bd72` |
| `--k-danger` | `#ff8f8f` |
| `--k-danger-soft` | `rgba(255, 143, 143, 0.1)` |
| `--k-danger-line` | `rgba(255, 143, 143, 0.4)` |

**Paper (the light counter-surface)**

| Token | Value |
|---|---|
| `--k-paper` | `#f2efe6` |
| `--k-paper-2` | `#e9e5da` |
| `--k-paper-line` | `rgba(14, 24, 18, 0.14)` |
| `--k-paper-text` | `#0b1711` |
| `--k-paper-muted` | `#4e5d55` |
| `--k-paper-emerald` | `#076a48` |

**Focus**

| Token | Value |
|---|---|
| `--k-focus` | `#7dffd0` |
| `--k-focus-paper` | `#045f3f` |

### 3.3 World B — application semantic tokens `[SHIPPED]`

Defined in `tokens.css`. Two explicit variable sets (`:root` and `.dark`), never
a partial override — a token can never be half-switched.

**Surfaces**

| Token | Light | Dark |
|---|---|---|
| `--color-background` | `#ffffff` | `#071426` |
| `--color-surface` | `#ffffff` | `#0e2233` |
| `--color-surface-elevated` | `#f2f6f8` | `#1f506b` |
| `--color-surface-sunken` | `#eaf0f4` | `#050f1c` |
| `--color-surface-inverse` | `#16333f` | `#e4f5f6` |

**Brand / primary**

| Token | Light | Dark |
|---|---|---|
| `--color-primary` | `#4c7c92` | `#b0e1e4` |
| `--color-primary-hover` | `#3a6b80` | `#c9ebed` |
| `--color-primary-active` | `#2e5c70` | `#dff2f4` |
| `--color-primary-subtle` | `#eff5f8` | `#16333f` |
| `--color-primary-subtle-hover` | `#deeaf0` | `#1f4655` |
| `--color-secondary` | `#b0e1e4` | `#4c7c92` |
| `--color-accent` | `#4c7c92` | `#b0e1e4` |
| `--color-accent-strong` | `#6b5f2e` | `#f1e6b6` |
| `--color-accent-subtle` | `#fbf7e8` | `#1f4655` |

**Text**

| Token | Light | Dark |
|---|---|---|
| `--color-text-primary` | `#16333f` | `#e4f5f6` |
| `--color-text-secondary` | `#3a5768` | `#c3d7df` |
| `--color-text-muted` | `#55707f` | `#aac2cd` |
| `--color-text-inverse` | `#ffffff` | `#071426` |
| `--color-text-brand` | `#2e5c70` | `#b6d2dd` |
| `--color-link` | `#2e5c70` | `#8fc4c7` |

**Borders**

| Token | Light | Dark |
|---|---|---|
| `--color-border` | `#dbe4ea` | `#1f3a4a` |
| `--color-border-strong` | `#7e97a5` | `#5d8a9e` |
| `--color-border-strong-elevated` | `#6d8794` | `#7fa8bc` |
| `--color-border-subtle` | `#eef3f6` | `#14293a` |

> Two strong-border tokens exist because of arithmetic, not taste. In dark mode
> a border on the card surface must be *lighter* than the surface, and on the
> elevated surface it must be lighter still. Darkening it is backwards and
> cannot reach 3:1.

**Status**

| Token | Light | Dark |
|---|---|---|
| `--color-success` | `#1f6b4a` | `#86d8b2` |
| `--color-success-subtle` | `#e6f4ee` | `#10332a` |
| `--color-warning` | `#8a6410` | `#e8c76a` |
| `--color-warning-subtle` | `#fbf3dd` | `#33290e` |
| `--color-error` | `#a3282d` | `#f7b0b2` |
| `--color-error-subtle` | `#fbeaea` | `#3a1a1e` |
| `--color-info` | `#2e5c70` | `#b0cdd9` |
| `--color-info-subtle` | `#eff5f8` | `#16303f` |

**Interaction**

| Token | Light | Dark |
|---|---|---|
| `--color-focus` | `#2e5c70` | `#b0e1e4` |
| `--color-focus-ring` | `#4c7c92` | `#b0e1e4` |
| `--color-progress-track` | `#e4ebef` | `#16303f` |
| `--color-progress-fill` | `#4c7c92` | `#b0e1e4` |
| `--color-selected` | `#deeaf0` | `#1f4655` |
| `--color-selected-border` | `#4c7c92` | `#b0e1e4` |
| `--color-scrim` | `rgba(7,20,38,0.5)` | `rgba(2,8,16,0.66)` |

**Elevation** — dark mode carries almost none; hierarchy comes from surface
lightness.

| Token | Light | Dark |
|---|---|---|
| `--shadow-card` | `0 1px 2px rgba(22,51,63,.05)` | `none` |
| `--shadow-raised` | `0 4px 16px rgba(22,51,63,.08)` | `0 4px 16px rgba(0,0,0,.4)` |
| `--shadow-overlay` | `0 16px 48px rgba(22,51,63,.16)` | `0 16px 48px rgba(0,0,0,.6)` |

**Header band** (`--color-hero-from/to/ink/ink-muted`) — the dark strip carrying
a page's single heading, so the heading stops competing with the rail, a status
pill and four stat tiles at the same level. A two-stop gradient of one hue; a
third stop would be decoration.

### 3.4 Reader surface themes `[SHIPPED]`

The reader carries its own theme, independent of the app's day/dark mode. A
reader who wants sepia on a light app picks it in the reader, and only the
`/reader` subtree changes. Four scopes in `tokens.css`:
`.reader-theme-light`, `.reader-theme-sepia`, `.reader-theme-night`,
`.reader-theme-contrast`. All four are contrast-tested.

A component **must not** carry a reader palette inline. Use the scope class.

### 3.5 Colour rules

**Do**
- Use semantic tokens only. `var(--color-text-muted)`, never `#55707f`.
- Let surface lightness carry hierarchy in dark mode.
- Pair every status colour with a text label.
- Use `--k-emerald-ink` on any emerald fill.

**Do not**
- Introduce a hex literal in a component. Add a token first.
- Use emerald as a large background wash. It is an accent, and it is loud.
- Use gradients decoratively. The two legal gradients are the header band and
  the hero glow.
- Use neon, glow, or bloom effects on emerald.
- Use pure black (`#000`) as a dark background. `#071426` exists for OLED comfort.
- Assume a colour that passes on the card surface passes on the elevated surface.
  It does not — that is why two strong-border tokens exist.

### 3.6 Proposed emerald migration `[PROPOSED]`

Not scheduled. Do not start it without an explicit request.

The goal is one accent across both worlds. The constraint is that World B's
`--color-primary` is used as a *text* colour in places, and `#00c781` is too
light for that on white (about 2.1:1).

Approach, in order:
1. Add an emerald ramp to `@theme` in `tokens.css`, mirroring the existing
   blue-ramp pattern: `--kalima-emerald-{900…50}`, steps of one hue.
2. Keep `--color-primary` as the *fill* role and repoint it to emerald-600
   (a text-safe step), not to `#00c781`.
3. Add `--color-accent-brand: #00c781` for the places that want the literal
   brand colour: the mark, the active nav indicator, the focus ring on dark.
4. Run `npm run audit:contrast`. Fix every named pair. Do not adjust colours in
   isolation — the test names the pair and the ratio.
5. Only then touch components.

The migration is a task with a test suite, not a find-and-replace.

---

## 4. Typography

### 4.1 Families `[SHIPPED]`

| Context | Stack | Token |
|---|---|---|
| Public surfaces | `'Geist', 'Vazirmatn', system-ui, -apple-system, sans-serif` | `--k-font` |
| Public surfaces, RTL | `'Vazirmatn', 'Geist', system-ui, -apple-system, sans-serif` | `--k-font-fa` |
| Internal app | `'Vazirmatn', 'Plus Jakarta Sans', system-ui, sans-serif` | `--font-sans` |
| Internal app, Latin | `Manrope` (via `html[lang='en']`) | `--font-sans` override |
| Monospace | `'IBM Plex Mono', ui-monospace, monospace` | `--font-mono` |

All faces are **self-hosted woff2** from this origin. No Google Fonts CDN, no
third party learns who is reading. Font binaries are owned by the Python repo
and copied in by `docs/build_fonts.py`; `public/fonts/` and
`src/styles/fonts.generated.css` are gitignored.

**Geist has no Arabic-script coverage.** It must never win an RTL run —
Vazirmatn is second in `--k-font` and first in `--k-font-fa`, and every RTL
sample opts in explicitly.

**Do not add a font.** Four families is already the ceiling: Vazirmatn for
Persian, Geist for public Latin display, Manrope for app Latin, IBM Plex Mono
for code and figures.

### 4.2 Scale `[SHIPPED]`

Declared in `@theme` in `tokens.css`. Sizes are `rem` so they respect the user's
browser setting — a hard-coded `px` breaks zoom on the pages that matter most.

| Token | Size | Line-height | Use |
|---|---|---|---|
| `--text-display` | 2.75rem (44px) | 1.12 | Landing hero only |
| `--text-h1` | 2rem (32px) | 1.25 | Page title |
| `--text-h2` | 1.5rem (24px) | 1.33 | Section / stat value |
| `--text-h3` | 1.25rem (20px) | 1.4 | Card title |
| `--text-body` | 0.9375rem (15px) | 1.85 | Running text |
| `--text-small` | 0.875rem (14px) | 1.7 | Secondary prose |
| `--text-label` | 0.8125rem (13px) | 1.6 | Field and control labels |
| `--text-button` | 0.8125rem (13px) | 1.6 | Button labels |
| `--text-caption` | 0.75rem (12px) | 1.7 | **Floor.** Metadata, badges |

**The 12px floor is not stylistic.** The caption step was 11px and was the
reported "the text is not readable". Latin at 11px is merely small; Persian is
not, because the letters join and the shapes are what tell them apart. At 11px
with 1.6 leading the descenders of one line touch the ascenders of the next.

`label` and `button` sharing 13px is the one allowed repeat, because a button
label and a field label are the same kind of thing: a short instruction in a
control.

### 4.3 Weights `[SHIPPED]`

| Weight | Use |
|---|---|
| 400 | Body |
| 500 | Emphasis inside prose |
| 600 | Labels, nav, buttons |
| 700 | Card titles, list titles |
| 800 | Page titles, stat values, section titles |

Never 900. Never faux-bold — Vazirmatn ships real weights; use them.

### 4.4 Rules

- Body text line-height ≥ 1.6. Persian joining breaks below it.
- `font-variant-numeric: tabular-nums` on every number in a column: counts,
  costs, durations, percentages, chunk indices. Misaligned digits read as noise.
- Headings use `text-wrap: balance` on public surfaces.
- Letter-spacing is `normal` except: `-0.01em` on `--text-h1`, `0.02em` on
  small uppercase eyebrows.
- No justified text. RTL justification produces rivers.

### 4.5 Multilingual typography

- Persian is the **default** language, not a translation layer. `fa.ts` is the
  source of `StringKey`; `en.ts` mirrors it.
- Persian numerals: the UI renders Persian digits in `fa` locale. Do not
  hardcode either form.
- ZWNJ (U+200C), soft hyphen and bidi controls are **kept**, not stripped.
  Both TS and Python keep them; JS once stripped ZWNJ that Python kept, which
  produced duplicate glossary terms. `npm run check:normalisation` covers 19
  awkward inputs — keep it green.
- Mixed-direction strings (a Latin book title in a Persian UI) need `<bdi>` or
  an explicit `dir` on the element. See §11.3.

---

## 5. Layout and spacing

### 5.1 Spacing scale `[SHIPPED]`

A 4px base. Every margin and padding in the app is one of these.

| Token | Value |
|---|---|
| `--spacing-1` | 0.25rem (4px) |
| `--spacing-2` | 0.5rem (8px) |
| `--spacing-3` | 0.75rem (12px) |
| `--spacing-4` | 1rem (16px) |
| `--spacing-5` | 1.25rem (20px) |
| `--spacing-6` | 1.5rem (24px) |
| `--spacing-8` | 2rem (32px) |
| `--spacing-10` | 2.5rem (40px) |
| `--spacing-12` | 3rem (48px) |

No 5px, no 7px, no 13px. If a gap needs a value that is not here, the layout is
wrong.

### 5.2 Radius `[SHIPPED]`

Deliberately restrained. Nothing goes past 14px except the modal, which is a
distinct surface.

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 4px | Badges, tiny chips, inner rows |
| `--radius-md` | 6px | Small controls |
| `--radius-control` | 8px | Buttons, inputs, tiles |
| `--radius-card` | 12px | Cards, sections |
| `--radius-panel` | 14px | Panels, sheets |
| `--radius-modal` | 16px | Dialogs only |
| `--radius-badge` | 999px | Pills |

Public surfaces use `--k-radius: 14px`.

### 5.3 Shell dimensions `[SHIPPED]`

| Element | Value |
|---|---|
| Desktop rail width | 15rem (`lg:me-60` offset) |
| Rail breakpoint | `lg` = 64rem (1024px) |
| Mobile bottom bar height | `--mobile-nav-height: 4rem`, floating `--mobile-nav-offset: 0.75rem` off the edges |
| Reserved below the page | `--mobile-nav-reserve` = height + 2 Ã— offset + safe area |
| Content max width (settings) | 76rem |
| Landing container | `--k-max: 1200px`, gutter `clamp(1.25rem, 4vw, 3rem)` |
| Toast inset | `--spacing-4` below `lg`, rail-clearing above |
| Virtual row height | `ROW_H = 96` — must match Python |

The mobile bar is 4rem because of what it holds: 8px top padding + 32px pill +
4px gap + 17px label ≈ 61px. At 3.5rem the bar was drawn ~9px taller than the
space reserved for it, and the difference was hidden only by page foot padding.

### 5.4 Breakpoints `[SHIPPED]`

Tailwind defaults, in `rem`:

| Name | Width | What changes |
|---|---|---|
| `sm` | 40rem (640px) | Two-column stat tiles |
| `md` | 48rem (768px) | Side-by-side comparison becomes viable |
| `lg` | 64rem (1024px) | **Rail appears, bottom bar disappears** |
| `xl` | 80rem (1280px) | Wider tables, three-column workspaces |

### 5.5 Vertical rhythm

- Page title → first content block: `--spacing-5`.
- Section → section: `--spacing-4` inside a card grid, `--spacing-6` between
  major page regions.
- Card padding: `--spacing-4`, rising to `--spacing-5` at `sm` and above.
- Form rows: `--spacing-3` gap; a `SettingRow` is label + control + optional
  hint, never more.

### 5.6 Layout anti-patterns

Rejected on sight:

- **Excessive cards.** If everything is a card, nothing is elevated. A page
  should have one clear primary surface and at most one secondary column.
- **Unnecessary containers.** A card around a single line of text is a border
  with no job.
- **Oversized headings.** `--text-display` is for the landing hero. A dashboard
  title at 44px is shouting.
- **Excessive rounding.** Past 14px the product reads as a toy.
- **Dense cluttered dashboards.** Four stat tiles, one active job, one attention
  list. That is a dashboard. Twelve widgets is a wall.
- **Large empty areas without purpose.** Whitespace must be doing hierarchy
  work, not just existing.
- **Nested scroll containers.** One scroll per axis per view.

---

## 6. Components

All primitives are `[SHIPPED]`. Class names below are the real ones in
`tokens.css` and `ui.css`. Reuse them; do not create a parallel set.

### 6.1 Buttons

Classes: `.btn` + `.btn-primary` | `.btn-secondary` | `.btn-ghost` |
`.btn-danger` | `.btn-icon` | `.btn-lang`.

| Variant | Fill | Ink | Use |
|---|---|---|---|
| `btn-primary` | `--color-primary` | `--color-text-inverse` | The one action on a surface |
| `btn-secondary` | transparent, `--color-border-strong` outline | `--color-text-primary` | Everything else |
| `btn-ghost` | none | `--color-text-secondary` | Tertiary, inline |
| `btn-danger` | `--color-error` | inverse | Destructive, always confirmed |
| `btn-icon` | none | `--color-text-secondary` | Square, icon only, needs `aria-label` |
| `btn-lang` | subtle | brand | Language switcher |

**Sizes:** default height 36px; `sm` 32px; `lg` 44px. Mobile primary actions are
≥ 44px tall.

**States**

| State | Behaviour |
|---|---|
| Hover | `background-color` / `border-color` shift, 150ms `--ease-out` |
| Active | One step darker (`--color-primary-active`) |
| Focus-visible | 2px `--color-focus-ring` outline, 2px offset |
| Disabled | `opacity: .6`, `cursor: not-allowed`, **no** hover transition |
| Loading | Label swaps to a spinner + verb ("Translating…"), width locked |

**Rules**
- One `btn-primary` per surface. Two competing primaries is a design failure.
- A destructive action is never `btn-primary`.
- Never animate `transform: scale` on hover — it shifts layout and reads cheap.
- A disabled button that gates something must explain why nearby
  (`reviewChecks` in `lib/calibrationSteps.ts` is the model: it answers *why
  not*, so a disabled button is an explanation rather than a dead end).

### 6.2 Inputs and fields

Classes: `.field-group`, `.field-hint`, `.field-error`, `.ui-select`,
`.ui-slider`, `.ui-switch`, `.ui-segmented`, `.ui-tabs`.

Anatomy: **label → control → hint → error**, in that order, always.

| Element | Spec |
|---|---|
| Label | `--text-label`, 600, `--color-text-primary` |
| Control | 36px tall, `--radius-control`, `--color-border-strong` edge |
| Hint | `--text-caption`, `--color-text-muted`, below the control |
| Error | `--text-caption`, `--color-error`, replaces the hint |
| Focus | `--color-focus-ring` 2px, never removed |

- Placeholder is a hint, never a label. A field with only a placeholder has no
  accessible name.
- Errors appear on blur or submit, not on every keystroke.
- `aria-describedby` links control to hint and error.
- Numeric fields use `inputmode` and `tabular-nums`.

### 6.3 Language selectors

`[SHIPPED]` as `Select` + the `/api/languages` endpoint.

- Source language may be `auto` (detected). Show the detected value once known,
  with the word "detected" — never silently pick one.
- Target language is explicit and required. No default that the user did not
  choose.
- The selector shows the language's own name in its own script, plus the English
  name in muted text. A Persian speaker looking for Japanese should see 日本語.
- Direction (RTL/LTR) is derived from the language, not guessed from the string.

### 6.4 Navigation items

`[SHIPPED]` — `nav.ts` is the single source of truth.

- `NAV` = 7 rail destinations; `MOBILE_NAV` = 5, in reading order.
- The split is declared in `nav.ts` so desktop and mobile cannot disagree.
- Icons are **named**, resolved by `NavIcon.tsx` to 24px strokes on
  `currentColor`. Never a text glyph — a glyph is a font lookup dressed as an
  icon, it cannot take a stroke weight, and a screen reader reads it aloud.
- Active state: `--color-selected` fill + `--color-selected-border` + brand ink.
- `primary: true` marks the one action worth keeping visible at rest (Add Book).
- Six mobile labels drop under 12px at 393px. Five is the ceiling — add a sixth
  only after measuring.

### 6.5 Cards and surfaces

`.surface-card` is the base. Structure: optional header (title + note + action),
body, optional footer.

- `--color-surface` fill, `--color-border` 1px, `--radius-card`,
  `--shadow-card`.
- Hover raises the border to `--color-primary`, 150ms. No lift, no scale.
- A card is a grouping, not a decoration. If it holds one line, drop the card.
- Selected state: `--color-selected` fill + `--color-selected-border`
  (see `.surface-card:has(>.lib-row[data-selected=true])`).

### 6.6 Book and project cards

`[SHIPPED]` in `library.css` (`.lib-cover`, `.lib-title`, `.lib-meta`,
`.lib-badges`, `.lib-progress-line`).

- Cover: 3rem × 4rem, `--radius-sm`, falls back to initials on
  `--color-primary-subtle` when no image.
- Title: `--text-body`, 700, `overflow-wrap: anywhere` — a 150-character filename
  must not widen the page.
- Meta line: format · language pair · date, `--text-caption`, muted.
- Badges: status + format. Status always has a label, never colour alone.
- Progress: `--color-progress-track` / `--color-progress-fill`, 4px, with a
  numeric figure beside it.
- **`min-w-0` on the card's text column.** Non-negotiable.

### 6.7 Dialogs, drawers, toasts

`.confirm-dialog` `[SHIPPED]`, `.toast` `[SHIPPED]`. Drawers `[PROPOSED]`.

**Dialog**
- Scrim `--color-scrim`, panel `--color-surface-elevated`, `--radius-modal`,
  `--shadow-overlay`.
- Max width 32rem for confirm, 48rem for content.
- Focus trapped, `Esc` closes, focus returns to the trigger.
- Enter animation: `jbt-scale-in` (opacity + `scale(.97)` + 4px rise), 200–280ms.
- Destructive confirms name the object and the consequence, and the confirm
  button repeats the verb ("Delete 3 books", not "OK").

**Toast**
- Bottom, `--spacing-4` inset, clears the rail above `lg`.
- `--text-caption`, 600, `--color-text-secondary`, `--color-border` top edge.
- One line. If it needs two, it is a dialog.
- Auto-dismiss 4s for success, persistent for error.
- Never the only signal that something failed.

**Drawer** `[PROPOSED]` — mobile navigation and the glossary panel on narrow
screens. Slides from the inline-end edge, 280ms `--ease-out`, scrim behind,
same focus rules as a dialog.

### 6.8 Tooltips

`[SHIPPED]` as `.gloss` (glossary term tooltips).

- `--color-surface-elevated`, `--color-border-strong-elevated`,
  `--radius-sm`, `--shadow-raised`.
- `--text-caption`, max-width `min(24rem, 80vw)`, wraps.
- Appears above the trigger, `--spacing-1` gap.
- Shows on hover **and** focus-visible — a keyboard user gets the same
  information.
- Never the only place critical information lives.

### 6.9 Progress indicators

`.progress-track` + `.progress-fill` `[SHIPPED]`.

- Track `--color-progress-track`, fill `--color-progress-fill`.
- Height 4px inline, 6px for a page-level run.
- **Always paired with a numeric figure**: `142 / 380 chunks`. A bar alone is
  not information.
- Indeterminate state: a shimmer on the track, not a fake percentage.
- `role="progressbar"` with `aria-valuenow` / `aria-valuemin` / `aria-valuemax`
  when determinate; omit `aria-valuenow` when not.

### 6.10 Skeletons

`.skeleton` `[SHIPPED]`, `jbt-shimmer` keyframes.

- Shape must match the content it replaces — same height, same radius, same
  column count.
- Shimmer 1.6s linear, `--color-surface-elevated` → `--color-surface-sunken`.
- Disabled entirely under `prefers-reduced-motion` (already handled).
- Show skeletons only after ~150ms of loading, so a fast response does not flash.
- Never a skeleton where an empty state is the truth.

### 6.11 Empty states

`.empty` `[SHIPPED]`.

Every empty state answers three questions: **what is missing, why it matters,
what to do next.**

- One short line of what is missing.
- One line of why it matters (optional, only if it is not obvious).
- One action, linking to the thing that fills it.
- No illustration unless it earns its bytes. An icon at most.

Example: "No translations yet. Upload a book to start your first one.
[Add a book]"

### 6.12 Error states

- Name what failed, in the user's language, in plain words.
- Offer the recovery action (Retry, Resume, Open settings).
- Never a raw exception, a stack trace, or an HTTP status alone.
- Backend Persian strings are mirrored in `SERVER_ERROR_EN`; an unmatched string
  passes through rather than being guessed at.
- A failed job is not a lost job: say whether it is resumable.

### 6.13 File upload zones

`[SHIPPED]` in `WorkspacePage`.

- Dashed `--color-border-strong` boundary, `--radius-panel`,
  `--color-surface` fill.
- Drag-over: border → `--color-primary`, fill → `--color-primary-subtle`,
  150ms. No scale, no glow.
- Accepts EPUB and PDF. Reject anything else with a named reason, not a generic
  failure.
- After drop: file preview with name, format, size, and a remove action.
- The zone is a `<label>` wrapping a visually-hidden `<input type="file">`, so
  keyboard and screen reader both work.
- Upload progress is real. Never a simulated bar.

### 6.14 Status indicators

`.badge` + `.badge-success` | `.badge-warning` | `.badge-error` |
`.badge-info` | `.badge-accent` `[SHIPPED]`.

Job statuses are exactly: `queued`, `running`, `stopping`, `paused`,
`completed`, `failed`, `cancelled`.

| Status | Badge | Meaning |
|---|---|---|
| `queued` | info | Waiting for a scheduler slot |
| `running` | accent | Chunks in flight |
| `stopping` | warning | Stop requested, finishing in-flight work |
| `paused` | warning | At rest, resumable |
| `completed` | success | Output written |
| `failed` | error | Terminal error, may still be resumable |
| `cancelled` | error (muted) | User cancelled |

- Pill shape, `--text-caption`, 600, `--color-*-subtle` fill with the matching
  ink.
- Always a label. Colour alone fails colour-blind users and screen readers.
- `statusLabel()` falls back to the raw status for unknown future values —
  never blank.

### 6.15 Tables and lists

`[SHIPPED]` — `VirtualChunkTable`, library rows.

- Header: `--color-surface-elevated` in dark, `--text-caption` 600, sticky.
- Row height is fixed and virtualised (`ROW_H = 96`). Changing it means changing
  three files.
- Numbers right-aligned in LTR, left-aligned in RTL, always `tabular-nums`.
- Row hover: `--color-surface-elevated`. Row selected: `--color-selected`.
- Every table needs a defined empty state and a defined loading state.
- Bulk actions go through one endpoint (`POST /api/library/bulk`, `ids` capped
  at 100 server-side). Never loop client-side.

### 6.16 Tabs

`.ui-tabs` / `.ui-tab` `[SHIPPED]`.

- Underline indicator on the active tab, `--color-primary`, 2px.
- `role="tablist"` / `role="tab"` / `aria-selected`; arrow keys move between tabs.
- The indicator slides, 180ms `--ease-out`. It does not fade.
- Tab labels are nouns. "Overview", "Chunks", "QA", "Log", "Files".

### 6.17 Sliders and switches

`.ui-slider`, `.ui-switch` `[SHIPPED]`.

- Slider: track `--color-progress-track`, filled portion `--color-primary`,
  thumb 16px with a 2px `--color-surface` ring. Current value always visible as
  text beside it.
- Switch: 36×20, knob 16px, `--color-primary` when on, `--color-border-strong`
  when off. `role="switch"` + `aria-checked`.
- Both are keyboard operable: arrows adjust, space toggles.

---

## 7. Application navigation

### 7.1 Information architecture `[SHIPPED]`

The rail, in order (from `nav.ts`):

| Route | Label (fa) | Purpose |
|---|---|---|
| `/` | داشبورد | Dashboard — what is running, what needs attention |
| `/workspace` | افزودن کتاب | **Add a book** — intake. The primary action. |
| `/convert` | تبدیل فایل | Format conversion |
| `/jobs` | پایش ترجمه | Translation monitor |
| `/library` | کتابخانه | Library — every book, every state |
| `/account` | پنل کاربری | Account, keys, billing |
| `/help` | مرکز راهنمای | Help center |

Plus non-rail routes: `/calibrations/:id` (the workshop), `/reader/:id`,
`/settings`, `/landing`, `/login`, `/signup`.

**`/reader` with no id is a dead end.** It names no book and renders NotFound.
Always link `/reader/:id`, and use `<Link to>` — a plain `<a href>` reloads the
whole app and drops the warm settings query.

### 7.2 Proposed IA `[PROPOSED]`

The brief names Home / Translations / Projects / My Books / AI Studio /
Settings. That vocabulary is **not** the shipped one, and renaming the rail is a
product decision, not a design-system one.

Mapping, if it is adopted:

| Proposed | Maps to today | Note |
|---|---|---|
| Home | `/` | Same page, possibly renamed |
| Translations | `/jobs` | The monitor is the translations view |
| Projects | — | **Does not exist as an entity.** See §8.4. |
| My Books | `/library` | Same page |
| AI Studio | `/calibrations/:id` | The workshop is the closest thing |
| Settings | `/settings` + `/account` | Currently split; merging is a proposal |

`[OPEN]` Whether "Projects" becomes a real entity or stays a synonym for a
translation job. Do not build a Projects page until that is decided — it would
be a page with no data model behind it.

### 7.3 Desktop rail `[SHIPPED]`

- 15rem wide, fixed, full height, `--color-surface-elevated` in dark.
- Mark at the top, destinations in the middle, view preferences (theme toggle)
  at the bottom.
- Active item: `--color-selected` fill, brand ink, 2px inline-start indicator.
- Collapsed rail `[PROPOSED]` — icon-only at 4rem, expands on hover with a
  180ms width transition. Not built.

### 7.4 Mobile navigation `[SHIPPED]`

- Floating island: a capsule (`--radius-badge`) inset `--mobile-nav-offset`
  (0.75rem) from the inline edges and lifted the same distance off the bottom
  edge, plus the notch's safe area. `--color-surface-elevated` with
  `--shadow-overlay`, so it reads as one object above the page rather than as
  part of the page frame.
- Capped at `--mobile-nav-max-width` (34rem) and centred: a tablet gets the same
  one island instead of a 1,000px strip.
- Five destinations inside it, `--mobile-nav-height` (4rem) tall.
- Selected item: pill indicator (`--color-nav-indicator`) with
  `--color-nav-indicator-ink`.
- The primary action (`/workspace`) keeps a faint indicator at rest.
- Theme toggle lives in the bar's **chrome slot**, a sibling of the `<ul>`, never
  a sixth `MOBILE_NAV` entry.
- The shell reserves `--mobile-nav-reserve` as bottom padding: the height plus
  the gap above and below the island. One composed token, so the padding and the
  bar's own position cannot drift apart.

### 7.5 Global search and command palette

Global search `[SHIPPED]` — the dashboard has scoped search, and the help center
has `HelpSearchDialog`.

Command palette `[PROPOSED]`. No `cmdk`, no palette component exists today.

Spec for when it is built:
- `Cmd/Ctrl+K` from anywhere in the app shell.
- Overlay panel, `--color-surface-elevated`, `--radius-modal`, top third of the
  viewport, max-width 40rem.
- Sections: Navigate (the seven rail destinations), Actions (Add a book, Resume
  last job), Books (search the library by title).
- Fuzzy match on label and on the Persian label.
- Arrow keys move, Enter runs, Esc closes. Focus trapped.
- Enter animation: `jbt-scale-in`, 200ms. Result list staggers 20ms per row,
  capped at 8 rows.
- **No fake commands.** If an action has no endpoint, it is not in the palette.

---

## 8. Translation UX patterns

This is the core of the product. Get this right and the rest is chrome.

### 8.1 The journey `[SHIPPED]`

```
Upload → Validate → Language → Calibration workshop → Translate → Monitor → Review → Export
```

**Important:** the shipped flow is not "pick a mode, then configure". It is
**intake → workshop → sealed profile → run**. `/workspace` stores the upload and
opens `/api/calibrations`; the workshop settles voice, glossary, model and budget
on 1–3 real samples; sealing it starts the full book.

This is the product's strongest idea and the least obvious one. The workshop
exists because translating a whole book on a guess is expensive and irreversible.

### 8.2 Stage: Book upload

| | |
|---|---|
| **Objective** | Get a file in with zero decisions |
| **Hierarchy** | Drop zone is the page's largest element; nothing competes |
| **Interaction** | Drag-drop, click, keyboard |
| **Loading** | Real upload progress |
| **Error** | Named reason (wrong format, too large, corrupt, encrypted) |
| **Empty** | The zone itself is the empty state |
| **Success** | File card appears, workshop opens |
| **Mobile** | Full-width zone, `min-height: 12rem`, tap opens the file picker |

Picking a file costs nothing — no job is created, no credit is spent.

### 8.3 Stage: File validation

- Format, size, encryption, and whether text is extractable.
- A scanned PDF with no text layer is a **different product path** (OCR), and
  today there is no OCR fast path — every PDF renders as image. Say so before
  the user pays for it.
- Validation failure names the file and the reason. Never "invalid file".

### 8.4 Stage: Language selection

- Source: detected or explicit. Show the detection with the word "detected".
- Target: required, no default.
- The pair is displayed as `English → فارسی`, with each side in its own script.
- Direction is derived: `fa`, `ar`, `he` are RTL; everything else LTR.

### 8.5 Stage: Quick vs Advanced

`[SHIPPED]` as the workshop's progressive disclosure, not as a mode switch.

- **Quick** = accept the defaults and seal. Tone, model, glossary and budget all
  have sensible defaults; the review step shows what they are.
- **Advanced** = the four workshop steps, each optional, each enterable at any
  time (`canEnterStep` returns true for all four — only the *seal* is gated).
- The distinction is not two applications. It is one workshop with defaults.

### 8.6 Stage: Translation configuration

Four steps, in order, from `WIZARD_STEPS`:

1. **Tone** — narrative / technical / dialogue, plus the author's voice marker.
2. **Models** — the model for samples vs the final run.
3. **Glossary** — proposed terms, user-approved. Never auto-added.
4. **Review and start** — three checks (`approved`, `verified`, `sealed`) and
   the seal button.

Each step is a card with a clear title, the decision, and its consequence in one
line. No step requires reading documentation.

### 8.7 Stage: Processing

The signature moment. See §10.5 for the animation.

- Bound to **real** job status and **real** chunk counts.
- The seven statuses are the only states. There is no "understanding your book"
  backend stage — the animation may be ambient, the labels may not lie.
- Progress is `completed / total` chunks, plus elapsed and estimated remaining.
- Pause is available and honest: `stopping` means in-flight work is finishing.
- Running out of credit **pauses** the job (resumable) with the exact remaining
  chunk count. It does not fail.

### 8.8 Stage: Review

- The monitor's five tabs: Summary, Chunks, QA, Log, Files.
- The reader (`/reader/:id`) for bilingual verification: paragraph pairing,
  columns mode, glossary panel, in-text notes.
- QA scores exist only when `quality_report` was requested, and `quality_report`
  is rejected in a calibration session. **Never show a quality score that was not
  computed.**

### 8.9 Stage: Export

- Ten output formats, from DOCX to SRT and QA reports.
- Export is per-job and per-format; the file is built server-side.
- A completed job's export is available from the monitor and the library.
- SRT output is currently untranslated content — do not present it as a
  translation.

### 8.10 The four nouns

These are distinct and must not be conflated in UI copy:

| Noun | What it is | Backed by |
|---|---|---|
| **Source book** | The uploaded file | A file in the upload dir |
| **Translation project** | The calibration session + its sealed profile | `calibrations` |
| **Translation version** | A run of a project — a job | `jobs` |
| **Exported file** | A rendered output in one format | A file in `/output/` |

There is **no** `projects` table. "Project" in the UI means the calibration
session. Do not invent a Projects entity in a design without a data model.

---

## 9. Professional workspace

Reusable patterns for the surfaces professionals live in.

### 9.1 Workspace layout

A consistent three-zone frame across monitor, reader and workshop:

```
┌─────────────────────────────────────────────┐
│ Header band: title · status · primary action│
├──────────────┬──────────────────────────────┤
│ Context rail │ Working pane                 │
│ (chapters,   │ (the thing being worked on)  │
│  tabs,       │                              │
│  filters)    │                              │
└──────────────┴──────────────────────────────┘
```

- Header band uses `--color-hero-*`. It carries exactly one heading.
- Context rail is 15–20rem, collapsible below `lg`.
- Working pane is `minmax(0, 1fr)` — always, or long content widens the page.
- Below `lg` the rail becomes a drawer or a tab strip. Never a squeezed column.

### 9.2 Chapter navigation

`[SHIPPED]` in the reader.

- Ordered list of chapters with the current one marked.
- Chapter images load lazily; the list does not wait for them.
- Doubled chapter titles are a Python-side defect
  (`stripDuplicatedHeading` / `stripLeadingTitle` in `lib/chunks.ts` are
  workarounds) — fix in `app/`, not in the UI.

### 9.3 Source / target comparison

`[SHIPPED]` — `.reader-columns-grid`, paragraph pairing.

- Two columns, `minmax(0,1fr)` each, `--spacing-4` gap.
- Each column scrolls independently, `height: clamp(340px, 100vh - 300px, 860px)`.
- Sticky column headers naming the language.
- Below 760px the grid collapses to one column and the columns stop scrolling
  independently.
- Paragraph pairing highlights the corresponding block on hover.
- **Direction is per-column.** A source in English and a target in Persian means
  one LTR column and one RTL column, side by side. Do not force one direction on
  the pair.

### 9.4 Translation review

- Chunk table: index, status, source length, target length, score.
- Selecting a chunk shows source and target side by side.
- Editing a translation is per-chunk and marks the chunk dirty.
- Re-running a chunk costs money — say so on the button.

### 9.5 Terminology management

`[SHIPPED]` — `GlossaryPanel`, `GlossaryReview`.

- Terms are `source → target`, with an optional note.
- Proposed terms arrive in a review table; the user ticks approvals.
- A server-side filter drops terms not literally present in the sampled text.
- **Never auto-add during translation.** The glossary is snapshotted at job
  start so chunk 1 and chunk 300 use the same terms.
- Term keys keep ZWNJ, soft hyphen and bidi controls. Both TS and Python keep
  them; stripping them produces duplicate terms.

### 9.6 AI assistance

`[SHIPPED]` as the calibration samples and the translation itself.

- AI output is always presented as a **proposal** until a human approves it.
- Never present model output as verified fact.
- Cost is shown before the action, not after.

### 9.7 Version history

`[PROPOSED]` — partially shipped as job history.

- A project can have multiple runs (versions).
- Each version records: model, tone, glossary snapshot, chunk count, cost, date.
- Diffing two versions is `[BLOCKED]` — no diff endpoint exists.

### 9.8 Export management

- Format list with a one-line description of each.
- Export is server-built; large exports take time and show real progress.
- A zip download is built whole server-side — never a streamed zip (the HTTP/1.0
  handler corrupts it on disconnect).
- `ids` for bulk download is capped at 100.

---

## 10. Motion design

Motion is a pillar, not polish. This section is the specification.

### 10.1 Philosophy

All animation must feel **smooth, purposeful, precise, fluid, responsive,
premium, natural**.

Motion communicates: state change, navigation, processing, progress, completion,
user interaction. Motion that exists only to decorate is removed in review.

**Direction: 70% Apple-like fluidity + Raycast-like precision, with 30%
cinematic transformation reserved for key product moments.** The percentages are
emphasis, not a time budget. In practice: most of the product moves in 150–260ms
with a decisive ease-out; the translation run and the delivery are allowed to be
slower and more theatrical.

### 10.2 The stack `[SHIPPED]`

**There is no animation library.** Verified: no Framer Motion, no GSAP, no
Lottie, no Rive, no `motion` package.

What exists:
- CSS `transition` on `background-color`, `border-color`, `color`, `transform`,
  `opacity`, `box-shadow`, `grid-template-rows`, `clip-path`, `stroke-dashoffset`.
- CSS `@keyframes`: `jbt-fade-in`, `jbt-scale-in`, `jbt-shimmer`, `tool-in`,
  `k-rise`, `k-panel-in`, `k-pulse`, `k-rule-in`, `k-lang-in`, `k-lang-timer`,
  `k-sheet-in`, `k-auth-*`.
- One `IntersectionObserver` reveal system (`useReveal` in `LandingPage.tsx`).

**Adding a dependency is a proposal, not a default.** CSS transitions and
keyframes cover everything in this document except the signature processing
animation, and even that is achievable with SVG + CSS. If a future animation
genuinely needs a timeline, argue for it in a PR with the bundle cost.

### 10.3 Motion tokens `[PROPOSED]`

The codebase currently hardcodes durations per rule (150ms, 160ms, 180ms, 200ms,
240ms, 260ms, 280ms, 320ms, 420ms). That works but drifts. The proposal is to
declare these in `@theme` in `tokens.css` beside `--ease-out`:

```css
@theme {
  /* Durations */
  --duration-instant: 100ms;   /* button press feedback */
  --duration-fast: 150ms;      /* hover, colour, border */
  --duration-base: 200ms;      /* dropdown, tooltip, tab indicator */
  --duration-slow: 260ms;      /* dialog, page transition */
  --duration-slower: 400ms;    /* panel expand, complex layout */
  --duration-cinematic: 800ms; /* translation stage transition */
  --duration-celebration: 1100ms; /* delivery reveal */

  /* Easings */
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);      /* default: decisive, settles */
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);   /* symmetric moves */
  --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1); /* overshoot, use sparingly */
  --ease-linear: linear;                            /* shimmer, indeterminate only */
}
```

Public surfaces already have `--k-ease: cubic-bezier(0.22, 1, 0.36, 1)` — the
same curve. Keep them separate; the worlds are separate.

**Which easing, when:**

| Easing | Use | Do not use for |
|---|---|---|
| `--ease-out` | 90% of everything. Entrances, hovers, state changes. | Loops |
| `--ease-in-out` | A thing that moves and comes back | Entrances |
| `--ease-spring` | A single element arriving with weight (a card, a badge) | Anything repeated, anything large |
| `--ease-linear` | Shimmer, indeterminate progress | Anything a user triggered |

**Duration guidance**

| Interaction | Duration |
|---|---|
| Button press feedback | 100–160ms |
| Hover (colour, border) | 150–200ms |
| Dropdown / tooltip | 180–240ms |
| Dialog | 200–280ms |
| Page transition | 180–260ms |
| Complex layout transition | 400–800ms |
| Success / completion | 700–1200ms |

**Do not apply one preset to every component.** A tooltip at 260ms feels
sluggish; a dialog at 150ms feels abrupt. The table above is the rule.

### 10.4 Micro-interactions `[SHIPPED]`

| Element | Motion | Spec |
|---|---|---|
| Button | Colour + border | 150ms `--ease-out`. No scale. |
| Button (press) | `transform: scale(.98)` | 100ms, returns on release |
| Rail item | Fill + indicator | 150ms `--ease-out` |
| Nav indicator | `inset-inline-start` slide | 150ms `--ease-out` |
| Card | Border colour | 150ms `--ease-out`. No lift. |
| Book cover | `transform: translateY(-2px)` on hover | 200ms, max 2px |
| Dropdown | `jbt-scale-in` | 180–240ms |
| Dialog | `jbt-scale-in` | 200–280ms |
| Tab indicator | Slide | 180ms `--ease-out` |
| Collapsible | `grid-template-rows: 0fr → 1fr` | 150ms. Never `max-height`. |
| Toast | `jbt-fade-in` + 8px rise | 200ms in, 150ms out |
| Skeleton | `jbt-shimmer` | 1.6s linear, infinite |
| Focus ring | Instant | **Never animate a focus ring.** |

The collapsible rule is worth stating plainly: `max-height` has to be guessed,
and when the guess is short the content is clipped at the end of the transition.
`grid-template-rows` goes from `0fr` to `1fr`, which is the content's own height,
so nothing is clipped and no magic number is involved. The inner div must have
`overflow: hidden` or nothing collapses.

### 10.5 The signature translation animation `[PROPOSED]`

The most important motion in the product. **Do not settle for a progress bar and
a spinner.**

The narrative: a book being read, understood, transformed, checked, and
delivered.

**Stage 1 — Reading the book**
- A book representation appears: a stack of page edges, or the cover with a
  subtle page-flutter.
- Pages shift by 1–2px on a slow loop (2.4s, `--ease-in-out`).
- Label: "Reading the book". Bound to `queued` → `running`.

**Stage 2 — Understanding content**
- Lines of text receive a scanning highlight: a `--color-emerald-soft` band
  sweeping top-to-bottom, 1.8s, `--ease-in-out`.
- Communicates extraction, not magic.
- Label: "Preparing the text".

**Stage 3 — Translation**
- Emerald particles or flowing typographic elements move from the source column
  to the target column.
- Restrained: 6–12 particles, 1.2s travel, `--ease-out`, staggered 80ms.
- This is the one place `--ease-spring` is allowed.
- Label: "Translating" + real `completed / total` chunks.

**Stage 4 — Quality review**
- A scan line passes over the target column once, 900ms.
- Completed segments get a restrained check, staggered 40ms.
- Label: "Reviewing". **Only shown when a QA pass is actually running.**

**Stage 5 — Preparing your book**
- Pages settle, the book representation reforms.
- The final cover resolves from `opacity: 0` + `scale(.96)` over 600ms.
- Label: "Preparing your book".

**Hard constraints**

- **The animation must be synchronized with real processing events and actual
  backend statuses.** The seven statuses are the vocabulary.
- **Never show fake progress, false completion, or fabricated quality scores.**
- If the backend exposes only a general status, represent that honestly while
  the ambient animation continues. An honest indeterminate state beats a lying
  determinate one.
- Stage 4 must not appear unless a QA pass is running. `quality_report` is
  rejected in calibration sessions, so most runs never reach it.
- Under `prefers-reduced-motion`, all five stages collapse to a static
  illustration plus the real numeric progress. Not a faster animation — no
  animation.

**Implementation note:** SVG + CSS is sufficient. Particles are `<circle>`
elements with `transform` + `opacity` transitions. Do not reach for a canvas
library.

### 10.6 The delivery animation `[PROPOSED]`

The completed translation deserves a memorable but tasteful reveal.

1. Processing visuals settle over 400ms (`--ease-out`).
2. The translated book cover resolves: `opacity 0 → 1`, `scale(.94 → 1)`,
   600ms, `--ease-spring`.
3. A single restrained success mark: a check drawn with `stroke-dashoffset`
   0.5s `--ease-out` (the pattern already exists in `pages/account.css`).
4. Download and review actions fade in, staggered 60ms.
5. Total: ~1100ms. It must not block interaction — the actions are clickable
   from the moment they are visible.

It communicates **a complete book has been delivered**, not **a background job
finished**. The copy says so: "Your book is ready" with the title, not "Job
completed".

Under reduced motion: the cover and actions appear immediately, no stagger.

### 10.7 Upload animation `[SHIPPED]` (partially)

What exists: the drag-over border and fill transition at 150ms.

`[PROPOSED]` full sequence:
1. Drag enters the zone → border → `--color-primary`, fill →
   `--color-primary-subtle`, 150ms.
2. Drop → the file card enters with `jbt-scale-in`, 200ms.
3. Metadata (name, format, size) staggers in at 40ms intervals.
4. Validation result appears with a 150ms fade — success or a named error.

**Animations must never interfere with file interaction.** The drop target stays
live throughout; nothing overlays it.

### 10.8 Motion engineering rules

**Prefer, in order:** CSS transition → CSS keyframes → SVG animation →
`IntersectionObserver`-driven class toggles → (justify) a library.

**Prioritise**
- `transform` and `opacity` only. They are compositor-friendly.
- `will-change` sparingly, and remove it after the animation.
- Avoid layout thrashing: never read `offsetHeight` in an animation loop.
- Clean up: disconnect observers, cancel animation frames, clear timers on
  unmount.
- Consistent behaviour across Chrome, Safari and Firefox.

**Never animate:** `width`, `height`, `top`, `left`, `margin`, `padding`,
`font-size`, `box-shadow` in a loop, or anything that triggers layout on every
frame. `grid-template-rows` is the one sanctioned exception, because it is the
only correct way to animate to an unknown height.

**Reduced motion is mandatory.** Every animation needs a branch. The pattern
already in the codebase:

```css
@media (prefers-reduced-motion: reduce) {
  .thing { animation: none; transition: none; }
}
```

And in JS, the `useReveal` pattern: check `matchMedia` **before** hiding
anything, so a reveal system that cannot run never hides content it cannot show.
That failure mode is worse than no animation at all.

**Global vs product-specific**

| Scope | Animations |
|---|---|
| Global, reusable | `jbt-fade-in`, `jbt-scale-in`, `jbt-shimmer`, `.collapsible`, button/card/tab transitions, focus rules |
| Public-surface only | `k-rise`, `k-panel-in`, `k-pulse`, `k-rule-in`, `k-lang-*`, `k-auth-*` |
| Product-specific | The five-stage translation animation, the delivery reveal, the upload sequence |

---

## 11. Responsive design

Mobile is not a compressed desktop. It is a different composition of the same
content.

### 11.1 Desktop (≥ 64rem)

- Full 15rem rail.
- Multi-column where it earns it: dashboard `minmax(0,1fr) 20rem`, settings
  `15rem minmax(0,1fr)`, comparison `1fr 1fr`.
- Side-by-side comparison when space permits.
- Advanced workspace visible without a drawer.
- Hover states are available and used.

### 11.2 Mobile (< 64rem)

- Rail → bottom bar (5 items), or a drawer `[PROPOSED]`.
- Single column everywhere. No horizontal scroll, ever.
- Focused workflows: one decision per screen in the workshop.
- Upload: full-width zone, tap opens the picker, `capture` not forced.
- Language selectors: full-width, native-feeling, no custom dropdown that
  breaks on iOS.
- Touch targets ≥ 44×44 CSS px.
- Hover states must have a non-hover equivalent — a phone has no hover.
- Motion is shorter (100–180ms) and never blocks scroll.
- The bottom island's footprint (`--mobile-nav-reserve`) is reserved by the
  shell, so nothing hides behind it.

**The three mobile bugs already paid for — do not reintroduce them:**
1. `min-w-0` missing on a grid item → a 150-character filename widened the page
   to 1,608px on a 390px phone.
2. `truncate` in an RTL line cuts the containing block's inline end → a long
   Latin filename showed its tail and lost the identifying part. Put `dir="ltr"`
   on the truncating element itself. `<bdi>` does not help.
3. `min-h-dvh` stacked on the shell → `dvh` re-resolves when the browser bar
   slides, so the page grew while scrolling. Viewport height is owned once, in
   `tokens.css` `body`.

### 11.3 RTL and LTR

Kalima translates between writing directions, so **both directions appear on the
same screen** — routinely.

**Layout**
- Use logical properties everywhere: `margin-inline-start`, `padding-inline`,
  `inset-inline-start`, `border-inline-end`. Never `left`/`right`.
- `dir` is set on `<html>` from the active UI language, and overridden per
  content block when the content's direction differs from the UI's.
- Icons that encode direction (arrows, chevrons, back) mirror in RTL. Icons that
  encode an object (a book, a document, a lock) do not.
- The rail is on the inline-start side, which is right in RTL.

**Text**
- A Latin book title inside a Persian sentence needs `<bdi>` or an explicit
  `dir="ltr"` on the element.
- Numbers: Persian digits in `fa`, Latin in `en`. Do not mix within one figure.
- Punctuation at a direction boundary is the classic failure. Test with a title
  like `"The 3 Body Problem"` in a Persian list.
- ZWNJ and bidi controls are preserved, never stripped.

**Comparison views**
- Source and target columns each carry their own `dir`. An LTR source beside an
  RTL target is correct and expected.
- Column headers name the language, not the direction.

**Never assume** all translated books use the same direction as the UI.

---

## 12. Accessibility and performance

### 12.1 Accessibility — mandatory

| Requirement | Standard |
|---|---|
| Contrast | WCAG 2.2 AA. 4.5:1 text, 3:1 non-text. Asserted by `tests/tokens.contrast.test.ts` (144 pairs) and `npm run audit:contrast` (622 elements, both themes). |
| Keyboard | Every interactive element reachable and operable. No traps except dialogs, which trap deliberately and release on close. |
| Focus | Visible on every focusable element. 2px `--color-focus-ring`, 2px offset. Never `outline: none` without a replacement. |
| Screen readers | Semantic HTML first. `aria-label` on icon-only controls. `aria-describedby` links hints and errors. Live regions for async status. |
| Labels | Every input has a visible label. Placeholder is not a label. |
| Colour | Never the only signal. Status always has a label. |
| Reduced motion | Every animation has a branch. |
| Touch targets | ≥ 44×44 CSS px on mobile. |
| Zoom | Usable at 200% with no loss of function. Sizes are `rem` for this reason. |
| Language | `lang` attribute set and updated on language change. |

**Skip links.** The rail is a long tab stop; a keyboard user needs a way past it.

**Live regions.** Job status changes announce politely (`aria-live="polite"`),
not assertively — a chunk completing is not an emergency.

### 12.2 Performance

| Concern | Rule |
|---|---|
| Animation | `transform` / `opacity` only. No layout animation in a loop. |
| Fonts | Self-hosted woff2, `font-display: swap`, subset. Never inline base64 (29KB → 370KB of uncacheable CSS). |
| Images | Chapter images lazy-loaded, served from `/reader/<id>/asset/*`. Covers are small. |
| Lists | Virtualised above ~100 rows (`VirtualChunkTable`, `ROW_H = 96`). |
| Loading | Skeletons after ~150ms, so fast responses do not flash. |
| Bundle | No animation library. Adding one is a measurable cost, not a free choice. |
| Queries | React Query caches; do not refetch on every mount. |
| Motion | Long animations must not block input. The delivery reveal is clickable from frame one. |

---

## 13. Implementation checklist

Before delivering any UI change:

- [ ] No hex literal in a component; tokens only
- [ ] No new font, no new animation library, no new UI library
- [ ] Existing components reused (`btn-*`, `badge-*`, `surface-card`, `Field`,
      `Select`, `Switch`, `Tabs`, `Slider`, `SegmentedControl`)
- [ ] `min-w-0` on every grid/flex item holding user text
- [ ] `dir="ltr"` on any truncating element in an RTL context
- [ ] Logical properties, not `left`/`right`
- [ ] Loading, error and empty states all defined
- [ ] Status shown with a label, not colour alone
- [ ] Every animation has a `prefers-reduced-motion` branch
- [ ] Focus visible on every interactive element
- [ ] Touch targets ≥ 44px on mobile
- [ ] Checked at 375 / 768 / 1024 / 1440
- [ ] Both themes checked
- [ ] RTL checked with mixed-direction content
- [ ] `npm run verify` passes
- [ ] `npm run audit:contrast` passes
- [ ] No fake data, no simulated backend state, no invented status
- [ ] No feature removed because it was absent from the concept

---

## 14. Open questions

Recorded rather than guessed. Do not resolve these by assumption.

1. **`[OPEN]` Emerald migration.** §3.6 proposes the path. Not scheduled. Until
   it runs, the app is blue and the public surface is emerald.
2. **`[OPEN]` "Projects" as an entity.** The proposed IA names it; no data model
   exists. Build it only after the decision.
3. **`[OPEN]` Merging `/settings` and `/account`.** Currently split by concern
   (app preferences vs identity/billing). The proposed IA has one Settings.
4. **`[OPEN]` Collapsed rail.** Proposed in §7.3, not built. Needs a decision on
   whether the rail is ever icon-only.
5. **`[BLOCKED]` Version diffing.** §9.7. No diff endpoint.
6. **`[BLOCKED]` Per-chapter progress in the UI.** The backend tracks chunks, not
   chapters. A chapter-level progress view would need backend work.
7. **`[BLOCKED]` Real QA scores outside `quality_report`.** The scorer exists but
   is opt-in and rejected in calibration sessions. Do not surface scores that
   were not computed.
8. **`[OPEN]` `design-system/j-book-translate/`.** Stale, committed, unreferenced.
   Deleting it is the user's call.
