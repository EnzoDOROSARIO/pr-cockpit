import { css } from '../design/css.ts'

export const handoffButtonStyle = css.class({
  '&[aria-disabled="true"]': { opacity: 0.5, cursor: 'not-allowed' },
})
