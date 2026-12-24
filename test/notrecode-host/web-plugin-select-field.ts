/**
 * Test stand-in for `@notrecode/web-plugin/select-field` (NOTREcode `packages/web-plugin/src/select-field.ts` at
 * 5996f265b): a component named `SelectField` with the host's props and its one event, `Changed`. The host draws it
 * with ui-kit's `Select`, which the page bundles; here a plain trigger stands in, since a parent's scene never renders a
 * child's view and reaches it with `childEmit(SelectField, key, SelectFieldEvents.Changed(...))`.
 */
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

const SelectFieldOption = Schema.Struct({ value: Schema.String, label: Schema.String, disabled: Schema.optionalKey(Schema.Boolean) })

const SelectFieldProps = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  value: Schema.String,
  options: Schema.Array(SelectFieldOption),
  disabled: Schema.optionalKey(Schema.Boolean),
  placeholder: Schema.optionalKey(Schema.String),
  wide: Schema.optionalKey(Schema.Boolean),
})

export const SelectFieldEvents = UiSchema.TaggedEnum({ Changed: { value: Schema.String } })

/** Names for the host's classes, which a control drawn like the select reads. */
export const selectFieldClasses = { trigger: 'select-field-trigger', value: 'select-field-value', chevron: 'select-field-chevron' }

const SelectFieldMessage = UiSchema.TaggedEnum({ Picked: { value: Schema.String } })

export const SelectField = Html.component({
  name: 'SelectField',
  props: SelectFieldProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: SelectFieldMessage,
  events: SelectFieldEvents,
}).make({
  init: $ => $.set({ open: false }),
  update: {
    Picked: ($, { value }) => $.emit(SelectFieldEvents.Changed({ value })),
  },
  view: h =>
    h.button
      .attr('type', 'button')
      .attr('aria-label', h.props.label)
      .attr('data-select-field', h.props.id)
      // The kit's Select counts `''` as nothing picked and shows the placeholder (the host passes `''` when none is given),
      // whatever option holds `''`: `filledOf` in @effect/ui-kit's internal/formInputs.ts.
      .children(h.props.value === '' ? (h.props.placeholder ?? '') : (h.props.options.find(option => option.value === h.props.value)?.label ?? h.props.value)),
})
