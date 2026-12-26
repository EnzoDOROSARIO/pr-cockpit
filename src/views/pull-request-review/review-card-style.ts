import { css } from '../design/css.ts'

export const reviewCardClasses = {
  card: css.class({
    minWidth: 0,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'lg',
    backgroundColor: 'bg-raised',
    overflow: 'hidden',
  }),
  dashedCard: css.class({
    minWidth: 0,
    borderWidth: '1px',
    borderStyle: 'dashed',
    borderColor: 'border-strong',
    borderRadius: 'lg',
    backgroundColor: 'bg-raised',
    overflow: 'hidden',
  }),
}
