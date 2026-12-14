import { define, presetConditions } from 'yumcss/preset'
import type { CsstypePreset } from 'yumcss/preset'

/**
 * The NOTREcode plugin styling contract as a YumCSS preset: the token names and their `--notre-*` variable names
 * mirror the host's preset (NOTREcode apps/web/README.md, "Styling a plugin view"). The values below are only fallbacks
 * for type checking and local builds: `scripts/build-ui.ts` drops the preset's `:root` declarations from the built
 * sheet, so every atom reads the page's own `var(--notre-…)` and follows its theme and color scheme.
 *
 * Add a token here only when the host publishes it: a name the page does not declare resolves to nothing.
 */
const tokens = /* @__PURE__ */ define.tokens({
  colors: {
    bg: '#ffffff',
    'bg-sidebar': '#fafafa',
    'bg-raised': '#ffffff',
    'bg-muted': '#f5f5f5',
    'bg-code': '#f5f5f5',
    'bg-hover': '#f0f0f0',
    'bg-active': '#ebebeb',
    'bg-inverse': '#171717',
    border: '#e5e5e5',
    'border-strong': '#d4d4d4',
    fg: '#171717',
    'fg-muted': '#525252',
    'fg-subtle': '#737373',
    'fg-inverse': '#fafafa',
    backdrop: 'rgb(0 0 0 / 0.4)',
    accent: '#4f46e5',
    'accent-fg': '#ffffff',
    'accent-subtle': '#eef2ff',
    'accent-ink': '#3730a3',
    success: '#16a34a',
    'success-subtle': '#f0fdf4',
    'success-ink': '#166534',
    warning: '#d97706',
    'warning-subtle': '#fffbeb',
    'warning-ink': '#92400e',
    danger: '#dc2626',
    'danger-subtle': '#fef2f2',
    'danger-ink': '#991b1b',
    focus: '#4f46e5',
  },
  /** The host's 8 px scale with quarter steps: `1` is 8 px, `0.5` is 4 px, `px` the hairline. */
  spacing: {
    '-1.5': '-12px',
    '-1': '-8px',
    0: '0',
    px: '1px',
    0.25: '2px',
    0.5: '4px',
    0.75: '6px',
    1: '8px',
    1.25: '10px',
    1.5: '12px',
    1.75: '14px',
    2: '16px',
    2.5: '20px',
    3: '24px',
    4: '32px',
    5: '40px',
    6: '48px',
  },
  radii: { px: '1px', xs: '2px', sm: '3px', md: '4px', lg: '6px', xl: '6px', full: '999px', round: '50%' },
  fonts: {
    sans: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  },
  fontSizes: {
    '3xs': '11px',
    '2xs': '12px',
    xs: '12px',
    sm: '13px',
    md: '13px',
    base: '14px',
    lg: '18px',
    xl: '22px',
    code: '0.9em',
    heading: '1.2em',
  },
  fontWeights: { normal: '400', medium: '500', semibold: '600' },
  lineHeights: { none: '1', snug: '1.35', tight: '1.5', code: '1.55', base: '1.6' },
  letterSpacings: { normal: '0', open: '0.01em', display: '-0.02em' },
  durations: { instant: '0ms', fast: '120ms', base: '160ms', moderate: '200ms', slow: '280ms' },
  easings: { out: 'cubic-bezier(0.23, 1, 0.32, 1)', 'in-out': 'cubic-bezier(0.77, 0, 0.175, 1)', drawer: 'cubic-bezier(0.32, 0.72, 0, 1)', hover: 'ease' },
})

/** `group` → `--notre-<prefix>-<name>`, spelled as the host spells it: `0.5` → `0-5`, `-1` → `neg-1`. */
// The `@__NO_SIDE_EFFECTS__` and `@__PURE__` marks let the island build drop the preset once every `css.class()` call is folded.
const authoredNames = /* @__NO_SIDE_EFFECTS__ */ (prefix: string, group: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.keys(group).map(name => [name, `${prefix}-${name.replace(/^-(?=\d)/, 'neg-').replaceAll('.', '-')}`]))

const tokenVariables = {
  colors: authoredNames('notre-color', tokens.colors),
  spacing: authoredNames('notre-space', tokens.spacing),
  radii: authoredNames('notre-radius', tokens.radii),
  fonts: authoredNames('notre-font', tokens.fonts),
  fontSizes: authoredNames('notre-text', tokens.fontSizes),
  fontWeights: authoredNames('notre-weight', tokens.fontWeights),
  lineHeights: authoredNames('notre-leading', tokens.lineHeights),
  letterSpacings: authoredNames('notre-tracking', tokens.letterSpacings),
  durations: authoredNames('notre-duration', tokens.durations),
  easings: authoredNames('notre-ease', tokens.easings),
}

const config: CsstypePreset['_config'] = {}

const color = { $tokens: 'colors' } as const
const space = { $tokens: 'spacing' } as const

/**
 * Colors, spacing, radii and type are token-only, as in the host: a raw hex or an off-scale spacing does not compile.
 * `$raw` is the escape hatch, and the lint config warns on it.
 */
export const prCockpitPreset = /* @__PURE__ */ define.preset(/* @__PURE__ */ define.theme({ config, tokens }), {
  conditions: {
    ...presetConditions,
    /** Hover tints only where a pointer can hover, as the host does. */
    _hover: ['@media (hover: hover)', '&:is(:hover, [data-hover])'],
    /** The host's phone layout: 44 px targets below 768 px. */
    phone: '@media (max-width: 767px)',
    wide: '@media (min-width: 768px)',
    /** A dock panel is not the viewport: these ask the nearest inline-size container. */
    paneNarrow: '@container (inline-size < 28rem)',
    paneCompact: '@container (inline-size < 42rem)',
  },
  tokenVariables,
  properties: {
    $all: true,
    color,
    backgroundColor: color,
    borderColor: color,
    outlineColor: color,
    fill: color,
    stroke: color,
    padding: space,
    paddingInline: space,
    paddingInlineStart: space,
    paddingInlineEnd: space,
    paddingBlock: space,
    paddingTop: space,
    paddingRight: space,
    paddingBottom: space,
    paddingLeft: space,
    margin: space,
    marginInline: space,
    marginInlineStart: space,
    marginInlineEnd: space,
    marginBlock: space,
    marginTop: space,
    marginRight: space,
    marginBottom: space,
    marginLeft: space,
    gap: space,
    rowGap: space,
    columnGap: space,
    borderRadius: { $tokens: 'radii' },
    fontFamily: { $tokens: 'fonts' },
    fontSize: { $tokens: 'fontSizes' },
    fontWeight: { $tokens: 'fontWeights' },
    lineHeight: { $tokens: 'lineHeights' },
    letterSpacing: { $tokens: 'letterSpacings' },
    transitionDuration: { $tokens: 'durations' },
    transitionTimingFunction: { $tokens: 'easings' },
  },
})
