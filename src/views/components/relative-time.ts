import type { Html } from '@effect/ui/html'

/**
 * How long ago something happened, as the host's lists write it (`5m`, `3h`, `2d`, then the day): measured from a
 * reference time the view is given (when the list was read), never from a clock the view reads, so a render is pure and
 * every row of one answer is aged from the same moment.
 */

/** A relative age: `short` for the row, `spoken` for a screen reader (`5 minutes ago`, `on Nov 2`). */
export interface RelativeAge {
  readonly short: string
  readonly spoken: string
}

const MINUTE_MILLIS = 60_000
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'} ago`

/** The calendar day in the viewer's time zone: `Nov 2`, with the year when it is not the reference's year. */
const dayLabel = (atMillis: number, nowMillis: number): string => {
  const at = new Date(atMillis)
  const day = `${MONTH_NAMES[at.getMonth()] ?? ''} ${at.getDate()}`
  return at.getFullYear() === new Date(nowMillis).getFullYear() ? day : `${day}, ${at.getFullYear()}`
}

/**
 * Describes how long before `nowMillis` the time `atMillis` was (both epoch milliseconds): `now` under a minute (and
 * for a time ahead of the reference, a clock that runs fast), minutes, hours, days for a week, then the day.
 */
export const describeRelativeAge = (atMillis: number, nowMillis: number): RelativeAge => {
  const minutes = Math.max(0, Math.floor((nowMillis - atMillis) / MINUTE_MILLIS))
  if (minutes < 1) {
    return { short: 'now', spoken: 'just now' }
  }
  if (minutes < 60) {
    return { short: `${minutes}m`, spoken: plural(minutes, 'minute') }
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return { short: `${hours}h`, spoken: plural(hours, 'hour') }
  }
  const days = Math.floor(hours / 24)
  if (days < 7) {
    return { short: `${days}d`, spoken: plural(days, 'day') }
  }
  const day = dayLabel(atMillis, nowMillis)
  return { short: day, spoken: `on ${day}` }
}

/** What a relative time draws: the moment, the reference it is aged from, and the verb it reads with (`Updated`). */
export interface RelativeTimeOptions {
  readonly atMillis: number
  readonly nowMillis: number
  readonly verb: string
}

/**
 * A relative time as a `<time>` element: the short age on the row, `Updated 5 minutes ago` for a screen reader, and
 * the full local date and time in its tooltip.
 */
export const RelativeTime = <M>(h: Html.H<M>, options: RelativeTimeOptions) => {
  const age = describeRelativeAge(options.atMillis, options.nowMillis)
  const at = new Date(options.atMillis)
  return h.time
    .attr('datetime', at.toISOString())
    .attr('aria-label', `${options.verb} ${age.spoken}`)
    .attr('data-tip', `${options.verb} ${at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`)
    .children(age.short)
}
