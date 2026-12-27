/**
 * Test stand-in for `@notrecode/web-plugin/icons`: the page's mask glyphs are class strings, so each name stands for a
 * class of its own (`icon-<name>`); a test never reads a glyph's shape.
 */
export const iconMasks = {
  plus: 'icon-plus',
  home: 'icon-home',
  globe: 'icon-globe',
  refresh: 'icon-refresh',
  chevron: 'icon-chevron',
  chevronDown: 'icon-chevron-down',
  clock: 'icon-clock',
  close: 'icon-close',
  copy: 'icon-copy',
  check: 'icon-check',
  search: 'icon-search',
  branch: 'icon-branch',
  panel: 'icon-panel',
  settings: 'icon-settings',
  folder: 'icon-folder',
  chat: 'icon-chat',
  file: 'icon-file',
  filter: 'icon-filter',
  arrowDown: 'icon-arrow-down',
  pencil: 'icon-pencil',
  link: 'icon-link',
  merge: 'icon-merge',
  pullRequest: 'icon-pull-request',
  alert: 'icon-alert',
  eye: 'icon-eye',
  undo: 'icon-undo',
  trash: 'icon-trash',
} as const
