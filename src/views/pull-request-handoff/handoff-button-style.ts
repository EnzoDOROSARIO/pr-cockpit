import { css } from '../design/css.ts'

export const handoffButtonStyle = css.class({
  maxWidth: '100%',
  whiteSpace: 'normal',
  '&[aria-disabled="true"]': { opacity: 0.5, cursor: 'not-allowed' },
})
