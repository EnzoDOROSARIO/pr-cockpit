/**
 * Test stand-in for `@notrecode/web-plugin/design` (NOTREcode `packages/web-plugin/src/design.ts` at 5996f265b): the
 * shared classes as names of their own, and `classes` as the host writes it.
 */
export const truncate = 'design-truncate'
export const phoneTargets = 'design-phone-targets'

/** Joins class strings; a `false` entry is a style that does not apply. */
export const classes = (...names: ReadonlyArray<string | false>): string => names.filter(name => name !== false).join(' ')
