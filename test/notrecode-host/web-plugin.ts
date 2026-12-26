/**
 * Test stand-in for `@notrecode/web-plugin` (NOTREcode `packages/web-plugin/src/island.ts` at 5996f265b), which the page
 * lends a prebuilt island at load time (vitest.config.ts maps the specifier here). `IslandParams` and `IslandEvents` are
 * copied as the host defines them; their types come from types/notrecode-host.d.ts.
 */
import { UiSchema } from '@effect/ui'
import { Context, Schema } from 'effect'

/** The parameters the host supplies to this instance, as text. */
export class IslandParams extends Context.Service<IslandParams, Readonly<Record<string, string>>>()('notrecode/web/IslandParams') {}

/** What an island asks of the page that hosts it. */
export const IslandEvents = UiSchema.TaggedEnum({
  OpenPanel: {
    kind: Schema.String,
    params: Schema.Record(Schema.String, Schema.Json),
    beside: Schema.optionalKey(Schema.Boolean),
    besideSameKind: Schema.optionalKey(Schema.Boolean),
    replace: Schema.optionalKey(Schema.Boolean),
  },
  TitleChanged: { title: Schema.String },
  ParamsChanged: { params: Schema.Record(Schema.String, Schema.Json) },
  PanelMoved: { params: Schema.Record(Schema.String, Schema.Json) },
  // oxlint-disable-next-line effecttsgo/schema-number -- copied as the host declares it (`packages/web-plugin/src/island.ts`)
  PressedSource: { kind: Schema.String, params: Schema.Record(Schema.String, Schema.Json), title: Schema.String, x: Schema.Number, y: Schema.Number },
  SendableChanged: { count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) },
  ThreadSettingDrafted: { key: Schema.NonEmptyString, value: Schema.NullOr(Schema.String) },
  RunCommand: { command: Schema.NonEmptyString, input: Schema.Record(Schema.String, Schema.Json) },
  LookAsked: { owner: Schema.String, theme: Schema.NullOr(Schema.String), layout: Schema.NullOr(Schema.String) },
  SettingChanged: { value: Schema.Json },
  Alerted: { message: Schema.String },
  ClosePrompt: { question: Schema.NullOr(Schema.String) },
})
export type IslandEvents = typeof IslandEvents.Type
