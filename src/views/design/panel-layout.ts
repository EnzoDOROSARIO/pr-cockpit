import { css } from './css.ts'

export const growRightWithinPane = css.class({
  '@container (inline-size >= 42rem)': {
    width: 'calc(50cqi + 50% - 24px)',
    maxWidth: 'none',
  },
  phone: {
    '&[class]': {
      width: 'calc(50cqi + 50% - 12px)',
    },
  },
})
