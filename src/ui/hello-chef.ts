import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { css } from './design/css.ts'

/**
 * PR Cockpit's first view: a panel that greets the chef. An Effect UI component the page mounts as an island, one per
 * open tab, styled with YumCSS atoms that read the page's `--notre-*` tokens.
 */

const HelloChefMessage = UiSchema.TaggedEnum({})
const HelloChefEvents = UiSchema.TaggedEnum({})

const styles = {
  page: css.class({
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100%',
    padding: 3,
    backgroundColor: 'bg',
  }),
  title: css.class({
    margin: 0,
    color: 'fg',
    fontFamily: 'sans',
    fontSize: 'xl',
    fontWeight: 'semibold',
    letterSpacing: 'display',
    lineHeight: 'snug',
  }),
}

export const HelloChef = Html.component({
  name: 'PrCockpitHelloChef',
  model: Schema.Struct({}),
  message: HelloChefMessage,
  events: HelloChefEvents,
}).make({
  init: $ => $.set({}),
  update: {},
  view: h => h.main.class(styles.page).attr('data-pr-cockpit', 'hello-chef').children(h.h1.class(styles.title).children('Hello Chef !')),
})

export default { component: HelloChef, events: HelloChefEvents }
