/**
 * The NOTREcode modules this repository imports at runtime. They are not on npm: the installation answers each import
 * with the copy it runs. A plugin file reads them through the shims NOTREcode writes into `src/node_modules/`
 * (docs/guide/plugin-author.md §1, `packages/runtime/src/plugin-api-modules.ts`); a prebuilt view reads the ones the page
 * lends (`LENT` in scripts/lent-modules.ts) from the page when it loads. These declarations type the part this repository
 * uses, copied from NOTREcode at 5996f265b; update them with the host when a signature moves.
 *
 * Under vitest, each of these modules resolves to its stand-in under test/notrecode-host/ instead (vitest.config.ts).
 */

// NOTREcode's kernel has no root module: each part is imported from its own subpath (`packages/kernel/package.json`
// `exports`), as `packages/runtime/src/plugin-api-modules.ts` lends them to a plugin file.

declare module '@notrecode/kernel/operation' {
  import type { Effect, Schema, Stream } from 'effect'

  /** `packages/kernel/src/operation.ts`. */
  export type UnaryKind = 'query' | 'mutation'
  export type StreamKind = 'stream' | 'subscription'
  export type Kind = UnaryKind | StreamKind

  /** An operation contract (`OperationDef` in `packages/kernel/src/operation.ts`), with the fields this plugin sets. */
  export interface OperationDef<I, O, E, K extends Kind> {
    readonly id: string
    readonly kind: K
    readonly version?: string
    readonly description?: string
    readonly input: Schema.Codec<I, unknown>
    readonly output: Schema.Codec<O, unknown>
    readonly error?: Schema.Codec<E, unknown>
    readonly onGenerationChange?: 'keep' | 'restart'
  }

  // oxlint-disable-next-line typescript/no-explicit-any -- the kernel's own erased registry type, copied as it is
  export type AnyOperation = OperationDef<any, any, any, Kind>

  export const defineOperation: <I, O, E = never, K extends Kind = Kind>(def: OperationDef<I, O, E, K>) => OperationDef<I, O, E, K>

  /** What an implementation produces: an Effect for unary kinds, a Stream for streaming kinds. */
  export type RunOf<K extends Kind, O, E, R> = K extends UnaryKind ? Effect.Effect<O, E, R> : Stream.Stream<O, E, R>
}

declare module '@notrecode/kernel/errors' {
  /**
   * The kernel errors an encoded call returns (`WireError`) and an invoke from a contribution adds (`InvokeError`), in
   * `packages/kernel/src/errors.ts`: Schema tagged errors, typed here by the fields this plugin reads.
   */
  export interface WireError {
    readonly _tag: 'OperationDenied' | 'ApprovalRequired' | 'ResolutionError' | 'InvalidInput' | 'PlanDrift' | 'OperationFailed'
    readonly message: string
    /** `OperationFailed` only: the operation's own error, encoded with its error Schema (`{ _tag: 'ThreadNotFound', … }`). */
    readonly error?: unknown
  }
  export interface InvokeError {
    readonly _tag: 'OperationDenied' | 'ApprovalRequired' | 'ResolutionError' | 'InvalidInput' | 'PlanDrift'
    readonly message: string
  }
}

declare module '@notrecode/kernel/kernel-service' {
  import type { WireError } from '@notrecode/kernel/errors'
  import type { Context, Effect, Schema } from 'effect'

  /** The kernel as a contribution reaches it at call time (`KernelShape` in `kernel-service.ts`): the member this plugin calls. */
  export interface KernelShape {
    /** Find by id, decode input, call, encode output and errors: how a plugin calls an operation whose contract it does not import. */
    readonly invokeEncoded: (operationId: string, input: unknown) => Effect.Effect<Schema.Json, WireError>
  }
  // `class Kernel extends Context.Service<Kernel, KernelShape>()('notrecode/Kernel') {}`, as a declaration file writes it.
  const KernelBase: Context.ServiceClass<Kernel, 'notrecode/Kernel', KernelShape>
  export class Kernel extends KernelBase {}

  /** `KernelNotReady` in `kernel-service.ts`: the kernel is still building its first generation. */
  export interface KernelNotReady {
    readonly _tag: 'KernelNotReady'
    readonly message: string
    readonly hint: string
  }

  /**
   * The kernel as a plugin's setup reaches it for the fibers it forks (`KernelHandleShape`): a contribution gets `Kernel`
   * at call time instead.
   */
  export interface KernelHandleShape {
    /** The kernel, or `KernelNotReady` while `makeKernel` still builds generation 1. */
    readonly current: Effect.Effect<KernelShape, KernelNotReady>
    /** Waits until the setup's generation is live. Use only from a fiber the setup forks, not the setup itself. */
    readonly ready: Effect.Effect<KernelShape>
  }
  /** Provided to every plugin setup (`Context.Reference` in `kernel-service.ts`). */
  export const KernelHandle: Context.Reference<KernelHandleShape>
}

declare module '@notrecode/kernel/contribution' {
  import type { InvokeError } from '@notrecode/kernel/errors'
  import type { Kernel } from '@notrecode/kernel/kernel-service'
  import type { AnyOperation, Kind, OperationDef, RunOf } from '@notrecode/kernel/operation'
  import type { Effect } from 'effect'

  /** One contribution to an operation (an `impl`, `around`, `finalize`…), opaque to a plugin. */
  export interface Contribution {
    readonly operationId: string
  }

  /**
   * What an observer sees of a call (`ObserveEvent` in `contribution.ts`). Unary calls: `Started`, then `Succeeded` or
   * `Failed`. Streams: `Started`, one `Element` per element, then `Completed` or `Failed`. A refused call: `Denied` or `Asked`.
   */
  export type ObserveEvent<I, O, E> =
    | { readonly _tag: 'Started'; readonly input: I }
    | { readonly _tag: 'Element'; readonly input: I; readonly output: O }
    | { readonly _tag: 'Succeeded'; readonly input: I; readonly output: O }
    | { readonly _tag: 'Completed'; readonly input: I; readonly elements: number }
    | { readonly _tag: 'Failed'; readonly input: I; readonly error: E | unknown }
    | { readonly _tag: 'Denied' | 'Asked'; readonly input: I; readonly reason: string; readonly by: string }

  /** The `observe` phase of a contribution spec (`ContributionSpec` in `contribution.ts`): watches calls, changes nothing. */
  export interface ObserveSpec {
    readonly phase: 'observe'
    /** Unique within its plugin; the kernel prefixes it with the plugin id. */
    readonly name: string
    readonly tap: (event: ObserveEvent<unknown, unknown, unknown>) => Effect.Effect<void, never, Kernel>
  }

  /**
   * One contribution applied to every operation `select` accepts (`EachContribution` in `contribution.ts`), other plugins'
   * included: what `whenLoaded` returns, and how a plugin observes an operation whose contract it does not import. The
   * kernel's `build` returns any contribution spec; this plugin builds observers only.
   */
  export interface EachContribution {
    readonly select: (operation: AnyOperation) => boolean
    readonly build: (operation: AnyOperation) => ObserveSpec
  }
  export const contributeEach: (each: EachContribution) => EachContribution

  /** Typed contribution builders (`contribute` in `contribution.ts`): the `impl` phase this plugin contributes. */
  export const contribute: <I, O, E, K extends Kind>(
    operation: OperationDef<I, O, E, K>,
  ) => {
    readonly impl: (spec: { readonly name: string; readonly run: (input: I) => RunOf<K, O, E | InvokeError, Kernel> }) => Contribution
  }
}

declare module '@notrecode/kernel/when-loaded' {
  import type { Contribution, EachContribution } from '@notrecode/kernel/contribution'

  /** Contributes only when the target operation is in the generation (`tools.exposed` may not be loaded). */
  export const whenLoaded: (contribution: Contribution) => EachContribution
}

declare module '@notrecode/kernel/plugin' {
  import type { Contribution, EachContribution } from '@notrecode/kernel/contribution'
  import type { AnyOperation } from '@notrecode/kernel/operation'
  import type { Effect, Scope } from 'effect'

  /** `Plugin` in `packages/kernel/src/plugin.ts`. */
  export interface Plugin<R = never> {
    readonly id: string
    readonly version: string
    readonly operations?: ReadonlyArray<AnyOperation>
    readonly setup: Effect.Effect<ReadonlyArray<Contribution | EachContribution>, unknown, Scope.Scope | R>
  }

  /** Infers the services setup needs; `Scope` is provided by the kernel. */
  export const definePlugin: <R = never>(plugin: {
    readonly id: string
    readonly version: string
    readonly operations?: ReadonlyArray<AnyOperation>
    readonly setup: Effect.Effect<ReadonlyArray<Contribution | EachContribution>, unknown, R>
  }) => Plugin<Exclude<R, Scope.Scope>>
}

declare module '@notrecode/storage' {
  import type { Effect } from 'effect'
  import type { SqlClient, SqlError } from 'effect/sql'

  /** One schema change of a plugin's tables (`packages/storage/src/index.ts`). */
  export interface Migration {
    /** Stable and unique within the plugin; applied migrations are recorded by id, so never rename one. */
    readonly id: string
    readonly run: Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient>
  }

  /** Runs `effect` in one SQLite transaction; a failure or defect rolls everything back. */
  export const transaction: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SqlError.SqlError, R | SqlClient.SqlClient>

  /**
   * Applies a plugin's pending migrations in order, in one transaction, and records them in `_migrations`. Forward-only
   * and safe on every start: a call with nothing pending writes nothing. Answers the ids it applied.
   */
  export const migrate: (options: {
    readonly plugin: string
    readonly migrations: ReadonlyArray<Migration>
  }) => Effect.Effect<ReadonlyArray<string>, SqlError.SqlError, SqlClient.SqlClient>
}

declare module '@notrecode/runtime-contracts/exposure' {
  import type { Contribution } from '@notrecode/kernel/contribution'

  /**
   * An operation a plugin's own views call and nothing else does: listed by `tools.ids` under `views`, never offered as a
   * tool (`ViewExposure` in `packages/runtime-contracts/src/exposure.ts`).
   */
  export interface ViewExposure {
    readonly _tag: 'View'
    readonly operation: string
    /** Set by `exposeTools({ defaults: true })` for a former row of the mcp plugin's harness catalog; a plugin leaves it out. */
    readonly harnessDefault?: boolean
    readonly reason: string
  }

  /** Adds entries to `tools.exposed` (a `finalize` contribution); this plugin passes only `View` entries. */
  export const exposeTools: (options: { readonly name: string; readonly entries: ReadonlyArray<ViewExposure>; readonly defaults?: boolean }) => Contribution
}

declare module '@notrecode/runtime-contracts/ui' {
  import type { EachContribution } from '@notrecode/kernel/contribution'
  import type { Schema } from 'effect'

  /** Where a contribution's code comes from (`UiSource` in packages/runtime-contracts/src/ui.ts). */
  export type UiSource =
    | { readonly _tag: 'Module'; readonly path: string }
    | {
        readonly _tag: 'Island'
        readonly module: string
        /** The prebuilt island in the plugin's `ui/` folder (`ui/<name>.js`). */
        readonly path?: string
        /** Its atoms, added to the page when the island first loads (`ui/<name>.css`). */
        readonly style?: string
      }
    | { readonly _tag: 'Frame'; readonly path: string }
    /**
     * A slot item with no code of its own (`CommandSource`): the page draws it as one of its own controls (a 30 px rail
     * button in `shell.rail-foot`) from the item's `title` and `icon`, and a press runs the page command (`page.*`). Its
     * `id` is the control's element id, so it must be unique on the page.
     */
    | { readonly _tag: 'Command'; readonly command: string; readonly input: Readonly<Record<string, Schema.Json>> }

  /**
   * The count a panel kind shows on its rail item and its tab (`PanelBadge`): the page calls the query `operation` with
   * `input` (default `{}`) and reads `field`, a dotted path into the answer; it reads again on every event of the `watch`
   * subscription, or every 30 s while the page is visible when the kind names none. Zero draws nothing.
   */
  export interface PanelBadge {
    readonly operation: string
    readonly input?: Readonly<Record<string, Schema.Json>>
    readonly field?: string
    readonly watch?: string
    readonly tone?: 'accent' | 'danger'
  }

  /** Where a panel opens when the palette or `page.panel.open` opens it (`PanelPlacement`). */
  export type PanelPlacement = 'main' | 'left' | 'right' | 'beside' | 'bottom'

  /** A dockable view: opened from a group's menu, the new-tab launcher or `page.panel.open { kind }`. */
  export interface PanelKind {
    readonly _tag: 'PanelKind'
    readonly plugin: string
    readonly id: string
    readonly title: string
    /** One line, at most 160 characters, shown where a list of views offers it. */
    readonly description?: string
    readonly icon?: string
    /** `false`: one instance at most; opening it again focuses the open one. Default true. */
    readonly multiple?: boolean
    /** `true`: offered a tab in the left sidebar's rail once per device. Default false. */
    readonly rail?: boolean
    /**
     * The params the body reads (`IslandParams`), each matching `/^[a-z][a-zA-Z0-9]{0,39}$/`. A body keeps its own with
     * `IslandEvents.ParamsChanged`, which the layout stores and mounts the body again on.
     */
    readonly params?: ReadonlyArray<string>
    /**
     * The params the view cannot open without: the palette, the new tab's launcher and the rail `+` never offer it bare,
     * and `page.panel.open` without one refuses, naming it. Each must be one of `params`.
     */
    readonly needs?: ReadonlyArray<string>
    /**
     * The param that makes two panels of this kind distinct: opening one whose value is open focuses it. Default: the
     * first of `params`. A panel whose value is empty or missing always opens a new tab. Must be one of `params`.
     */
    readonly instanceKey?: string
    readonly opensIn?: PanelPlacement
    /**
     * `true`: a view of one thread offered as an icon at the end of every thread's header, opening it on that thread
     * (`params.threadId`, which `params` must declare). Default false.
     */
    readonly threadLauncher?: boolean
    /** The palette row's words, when they are not `Open <title>`. */
    readonly paletteLabel?: string
    /** Other words a person may search for it by; the palette and the launcher match them. At most 160 characters. */
    readonly keywords?: string
    readonly badge?: PanelBadge
    /** `page` (default) centres the page in a 1200 px column, `lane` in an 880 px one, `false` fills the pane. */
    readonly pageColumn?: 'page' | 'lane' | false
    readonly source: UiSource
  }

  /** One `SlotItem.when` clause: the slot param `param` `equals` a text, is `not` it, or starts with `prefix`; exactly one of the three. */
  export interface SlotWhen {
    readonly param: string
    readonly equals?: string
    readonly not?: string
    readonly prefix?: string
  }

  /**
   * Something a plugin draws in a named place of the page (`SlotItem`): `thread.row.badges` hands each item the row's
   * `threadId`, `inPanel` and `selected` as `IslandParams`, and mounts one instance per row.
   */
  export interface SlotItem {
    readonly _tag: 'SlotItem'
    readonly plugin: string
    readonly slot: string
    readonly id: string
    readonly title?: string
    readonly icon?: string
    readonly before?: ReadonlyArray<string>
    readonly after?: ReadonlyArray<string>
    readonly rank?: number
    /** When the item draws, read from the slot's params before its code loads; every clause holds. Default: always. */
    readonly when?: readonly [SlotWhen, ...Array<SlotWhen>]
    /** Operation ids the item reads: the page leaves it out while one is not served by an enabled plugin. */
    readonly requires?: ReadonlyArray<string>
    readonly source: UiSource
  }

  export type UiContribution = PanelKind | SlotItem

  export const contributeUi: (options: { readonly plugin: string; readonly entries: ReadonlyArray<UiContribution>; readonly part?: string }) => EachContribution
}

declare module '@notrecode/runtime-contracts/ui-host' {
  import type { EachContribution } from '@notrecode/kernel/contribution'
  import type { Effect, Scope } from 'effect'

  /**
   * Serves the plugin's own `ui/` folder under `root` (`.js`, `.mjs`, `.css`, `.html`) through the `ui.module` operation
   * (`serveUiFolder` in `packages/runtime-contracts/src/ui-host.ts`).
   */
  export const serveUiFolder: (options: { readonly plugin: string; readonly root: string | undefined }) => Effect.Effect<EachContribution, never, Scope.Scope>
}

// ---------------------------------------------------------------------------------------------------------------------
// What the page lends a prebuilt island (`LentModules` in packages/web-plugin/src/shared-modules.ts): the parts the
// views import. The build leaves these imports out and reads them from the page when the island loads.
// ---------------------------------------------------------------------------------------------------------------------

declare module '@notrecode/web-plugin/client' {
  import type { InvokeError } from '@notrecode/kernel/errors'
  import type { OperationDef, StreamKind, UnaryKind } from '@notrecode/kernel/operation'
  import type { Context, Effect, Stream } from 'effect'

  /** `packages/transport/src/errors.ts`: the transport's own failures, Schema tagged errors. */
  export interface Disconnected {
    readonly _tag: 'Disconnected'
    readonly message: string
    readonly hint: string
  }
  export interface Unauthenticated {
    readonly _tag: 'Unauthenticated'
    readonly reason: string
    readonly hint: string
  }
  export interface ProtocolError {
    readonly _tag: 'ProtocolError'
    readonly message: string
  }

  /** What a remote call can fail with besides the operation's own error (`packages/transport/src/client.ts`). */
  export type ClientError = InvokeError | Disconnected | Unauthenticated | ProtocolError

  /** The page's connection to the kernel (`TransportClient`): the members the views call. */
  export interface TransportClient {
    readonly invoke: <I, O, E>(operation: OperationDef<I, O, E, UnaryKind>, input: NoInfer<I>) => Effect.Effect<O, E | ClientError>
    /**
     * A subscription whose operation and input match another caller's shares its one server stream. `replay` (a
     * snapshot-style feed: a snapshot, then changes) hands a late subscriber what the shared stream already sent, up to
     * 128 elements, so many islands follow one stream (`StreamOptions` in `packages/transport/src/client.ts`).
     */
    readonly stream: <I, O, E>(
      operation: OperationDef<I, O, E, StreamKind>,
      input: NoInfer<I>,
      options?: { readonly replay?: boolean },
    ) => Stream.Stream<O, E | ClientError>
  }

  /** The host's existing connection. All calls keep the same kernel checks as the page's other calls. */
  // `class KernelClient extends Context.Service<KernelClient, TransportClient>()('notrecode/web/KernelClient') {}`.
  const KernelClientBase: Context.ServiceClass<KernelClient, 'notrecode/web/KernelClient', TransportClient>
  export class KernelClient extends KernelClientBase {}
}

declare module '@notrecode/web-plugin' {
  import type { Component, UiSchema } from '@effect/ui'
  import type { KernelClient } from '@notrecode/web-plugin/client'
  import type { Context, Schema } from 'effect'

  /** The parameters the host supplies to this instance, as text (`packages/web-plugin/src/island.ts`). */
  const IslandParamsBase: Context.ServiceClass<IslandParams, 'notrecode/web/IslandParams', Readonly<Record<string, string>>>
  export class IslandParams extends IslandParamsBase {}

  /** What an island asks of the page that hosts it (`IslandEvents` in `packages/web-plugin/src/island.ts`). */
  export const IslandEvents: UiSchema.TaggedEnum<{
    readonly OpenPanel: Schema.TaggedStruct<
      'OpenPanel',
      {
        readonly kind: typeof Schema.String
        readonly params: Schema.$Record<typeof Schema.String, typeof Schema.Json>
        readonly beside: Schema.optionalKey<typeof Schema.Boolean>
        readonly replace: Schema.optionalKey<typeof Schema.Boolean>
      }
    >
    readonly TitleChanged: Schema.TaggedStruct<'TitleChanged', { readonly title: typeof Schema.String }>
    /**
     * The panel's own params, merged over the ones it has and kept with the layout, so a reload opens it where it was.
     * The body mounts again with them: send it for state worth a remount, not for every keystroke.
     */
    readonly ParamsChanged: Schema.TaggedStruct<'ParamsChanged', { readonly params: Schema.$Record<typeof Schema.String, typeof Schema.Json> }>
    readonly PressedSource: Schema.TaggedStruct<
      'PressedSource',
      {
        readonly kind: typeof Schema.String
        readonly params: Schema.$Record<typeof Schema.String, typeof Schema.Json>
        readonly title: typeof Schema.String
        readonly x: typeof Schema.Number
        readonly y: typeof Schema.Number
      }
    >
    readonly SendableChanged: Schema.TaggedStruct<'SendableChanged', { readonly count: typeof Schema.Int }>
    readonly ThreadSettingDrafted: Schema.TaggedStruct<
      'ThreadSettingDrafted',
      { readonly key: typeof Schema.NonEmptyString; readonly value: Schema.NullOr<typeof Schema.String> }
    >
    readonly RunCommand: Schema.TaggedStruct<
      'RunCommand',
      { readonly command: typeof Schema.NonEmptyString; readonly input: Schema.$Record<typeof Schema.String, typeof Schema.Json> }
    >
    readonly LookAsked: Schema.TaggedStruct<
      'LookAsked',
      { readonly owner: typeof Schema.String; readonly theme: Schema.NullOr<typeof Schema.String>; readonly layout: Schema.NullOr<typeof Schema.String> }
    >
    readonly SettingChanged: Schema.TaggedStruct<'SettingChanged', { readonly value: typeof Schema.Json }>
    readonly Alerted: Schema.TaggedStruct<'Alerted', { readonly message: typeof Schema.String }>
    readonly ClosePrompt: Schema.TaggedStruct<'ClosePrompt', { readonly question: Schema.NullOr<typeof Schema.String> }>
  }>
  export type IslandEvents = typeof IslandEvents.Type

  /** The default export at a plugin's `./ui/*` subpath, or of a prebuilt island. The host loads it only when drawn. */
  export interface IslandModule<Events = IslandEvents, R = KernelClient | IslandParams> {
    // oxlint-disable-next-line typescript/no-empty-object-type -- an island takes no props: `{}` as the host declares it, and `Mountable`'s props are invariant
    readonly component: Component.Mountable<{}, Events, R, never>
    readonly events: Schema.Codec<Events>
  }
}

declare module '@notrecode/web-plugin/panel' {
  import type { View } from '@effect/ui'
  import type { Html } from '@effect/ui/html'

  /** The empty state's glyphs: what kind of thing is missing (`panelIcons` in `packages/web-plugin/src/panel.ts`). */
  export const panelIcons: Readonly<Record<'inbox' | 'list' | 'clock' | 'users' | 'check' | 'search' | 'xCircle' | 'branch' | 'bolt' | 'box', string>>

  /** One look for every panel, as class strings (`panelClasses`). */
  export const panelClasses: Readonly<
    Record<
      | 'page'
      | 'pageLane'
      | 'column'
      | 'columnLane'
      | 'header'
      | 'grip'
      | 'heading'
      | 'titleRow'
      | 'leading'
      | 'title'
      | 'count'
      | 'subtitle'
      | 'actions'
      | 'toolbar'
      | 'filter'
      | 'filterLabel'
      | 'segmented'
      | 'segment'
      | 'check'
      | 'search'
      | 'field'
      | 'input'
      | 'section'
      | 'sectionHead'
      | 'sectionTitle'
      | 'sectionNote'
      | 'note'
      | 'notice'
      | 'list'
      | 'row'
      | 'rowStack'
      | 'rowHead'
      | 'rowMain'
      | 'rowTitle'
      | 'rowMeta'
      | 'rowAside'
      | 'rowActions'
      | 'mono'
      | 'cards'
      | 'card'
      | 'chips'
      | 'chip'
      | 'chipAccent'
      | 'chipSuccess'
      | 'chipWarning'
      | 'chipDanger'
      | 'empty'
      | 'emptyIcon'
      | 'emptyTitle'
      | 'emptyText'
      | 'error'
      | 'errorRecovery'
      | 'unknown'
      | 'unknownDot'
      | 'skeleton'
      | 'skeletonBar'
      | 'code',
      string
    >
  >

  interface HeaderOptions<C extends View.Children<unknown>> {
    readonly title: string
    /** How many the panel lists; omitted while unknown, so a first read never claims a `0`. */
    readonly count?: number | undefined
    readonly subtitle?: string | undefined
    readonly leading?: C
    /** The panel's actions, at the end: at most one primary. */
    readonly actions?: C
    readonly level?: 1 | 2
  }

  interface EmptyOptions<M> {
    readonly icon?: string
    readonly title: string
    readonly text?: string | undefined
    /** The one action, as its label and the message it sends. */
    readonly action?: { readonly label: string; readonly onPress: M } | undefined
    /** The attribute tests and the shell find this empty state by. */
    readonly marker?: string
  }

  interface ErrorOptions<M> {
    readonly message: string
    readonly id?: string
    /** What to change or do next, in the person's words. */
    readonly recovery?: string | undefined
    /** The one action that recovers (Retry), as its label and the message it sends. */
    readonly action?: { readonly label: string; readonly onPress: M } | undefined
  }

  interface SegmentedOptions<M> {
    readonly label: string
    readonly value: string
    readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
    readonly onPick: (value: string) => M
    /** The attribute each segment carries its value in, for tests and the URL readers. */
    readonly marker?: string
  }

  /** The shared parts as view functions any component's `h` draws (`PanelParts`). */
  export class PanelParts {
    static readonly header: <M, C extends View.Children<M>>(h: Html.H<M>, options: HeaderOptions<C>) => ReturnType<Html.H<M>['header']['children']>
    static readonly empty: <M>(h: Html.H<M>, options: EmptyOptions<M>) => ReturnType<Html.H<M>['div']['children']>
    static readonly error: <M>(h: Html.H<M>, options: ErrorOptions<M>) => ReturnType<Html.H<M>['p']['children']> | ReturnType<Html.H<M>['div']['children']>
    /** Prose whose `command` spans are code: a hint's backticks are markup, never characters a person reads. */
    static readonly inlineCode: <M>(h: Pick<Html.H<M>, 'code'>, text: string) => ReadonlyArray<string | ReturnType<Html.H<M>['code']['children']>>
    static readonly loading: <M>(
      h: Html.H<M>,
      options: { readonly label: string; readonly rows?: number; readonly marker?: string },
    ) => ReturnType<Html.H<M>['div']['children']>
    static readonly segmented: <M>(h: Html.H<M>, options: SegmentedOptions<M>) => ReturnType<Html.H<M>['div']['children']>
  }
}

declare module '@notrecode/web-plugin/icons' {
  /** The page's 16 px mask glyphs, in the text role of where they sit (`iconMasks`). */
  export const iconMasks: Readonly<
    Record<
      | 'plus'
      | 'home'
      | 'globe'
      | 'refresh'
      | 'chevron'
      | 'chevronDown'
      | 'clock'
      | 'close'
      | 'copy'
      | 'check'
      | 'search'
      | 'branch'
      | 'panel'
      | 'settings'
      | 'folder'
      | 'filter'
      | 'arrowDown'
      | 'link'
      | 'merge'
      | 'pullRequest'
      | 'alert'
      | 'eye',
      string
    >
  >
}

declare module '@notrecode/web-plugin/button-classes' {
  /** The page's buttons, as class strings (`buttonClasses`). */
  export const buttonClasses: Readonly<
    Record<
      | 'primary'
      | 'primarySm'
      | 'accent'
      | 'accentSm'
      | 'secondary'
      | 'secondarySm'
      | 'choice'
      | 'choiceHint'
      | 'ghost'
      | 'ghostSm'
      | 'ghostXs'
      | 'danger'
      | 'dangerGhost'
      | 'icon'
      | 'iconSm'
      | 'iconHeader'
      | 'iconSquare',
      string
    >
  >
}

declare module '@notrecode/web-plugin/design' {
  /** One line that ends in an ellipsis instead of wrapping. */
  export const truncate: string
  /** The element and every control inside grow to a 44 px touch target on a phone. */
  export const phoneTargets: string
  /** Joins class strings; a `false` entry is a style that does not apply. */
  export const classes: (...names: ReadonlyArray<string | false>) => string
}

declare module '@notrecode/web-plugin/dialog-chrome' {
  import type { Html } from '@effect/ui/html'

  /** One frame for every dialog and sheet a view draws itself (`dialogClasses`): the layer, its backdrop, the card, the title row, the footer. */
  export const dialogClasses: Readonly<Record<'layer' | 'backdrop' | 'sheet' | 'head' | 'title' | 'actions' | 'close', string>>

  /** The ghost icon button that closes a dialog, a sheet or a popover; its accessible name is `label` (default `Close`). */
  export const closeButton: <M>(h: Html.H<M>, input: { readonly onPress: M; readonly label?: string }) => ReturnType<Html.H<M>['button']['children']>
}

declare module '@notrecode/web-plugin/highlight' {
  import type { Effect } from 'effect'

  /** Code larger than this stays plain (`highlightLimits` in `packages/web-plugin/src/highlight.ts`). */
  export const highlightLimits: { readonly bytes: 200_000; readonly lines: 5000 }

  /** The roles shiki's CSS-variables theme names, as the page colours them. */
  export type Tone = 'keyword' | 'string' | 'comment' | 'constant' | 'function' | 'parameter' | 'punctuation' | 'link'

  /** One run of text in one colour; `tone: null` is the code's own text colour. */
  export interface Token {
    readonly text: string
    readonly tone: Tone | null
  }

  /** A run of one line's text: its tone and, when a range covers it, that range's index. */
  export interface Piece<T> {
    readonly text: string
    readonly tone: T | null
    readonly match: number | null
  }

  /**
   * The page's one syntax highlighter (shiki's core, the JavaScript regex engine and a curated grammar list, each loaded
   * the first time it is needed). Each token names its tone; the tone's class is in `highlight-tones`.
   */
  export class Highlight {
    static readonly tones: readonly ['keyword', 'string', 'comment', 'constant', 'function', 'parameter', 'punctuation', 'link']
    /** The grammar for a fence's language (`ts`) or a file path (`src/a.ts`, `Dockerfile`); undefined for anything else. */
    static readonly languageOf: (hint: string) => string | undefined
    /**
     * `code` as lines of tokens in `language` (a fence's name or a file path), or null when it stays plain: a language
     * with no grammar, code over `highlightLimits`, or a grammar that failed to load. Never fails.
     */
    static readonly lines: (input: { readonly code: string; readonly language: string }) => Effect.Effect<ReadonlyArray<ReadonlyArray<Token>> | null>
    /** One line's tokens cut at the edges of `ranges`, so a mark draws over the colours without losing them. */
    static readonly splitPieces: <T>(input: {
      readonly tokens: ReadonlyArray<{ readonly text: string; readonly tone: T | null }>
      readonly ranges: ReadonlyArray<{ readonly start: number; readonly end: number; readonly index: number }>
    }) => ReadonlyArray<Piece<T>>
  }
}

declare module '@notrecode/web-plugin/highlight-tones' {
  import type { Tone } from '@notrecode/web-plugin/highlight'

  /** The class that colours each tone. The classes are in the page's stylesheet, so an island ships no CSS for them. */
  export const toneClasses: Readonly<Record<Tone, string>>
}

declare module '@notrecode/web-plugin/errors' {
  /** A failed call in the page's words: the line to draw, and the wire tag kept apart. */
  export interface DescribedError {
    readonly text: string
    readonly tag: string
  }
  /** A failed operation in the words of the page: what happened, then one step the page can take. */
  export const explainError: (error: unknown) => DescribedError
  /** The one line a failure shows: `explainError`'s words. */
  export const describeError: (error: unknown) => string
}

declare module '@notrecode/web-plugin/select-field' {
  import type { Component, UiSchema } from '@effect/ui'
  import type { Schema } from 'effect'

  /** One option of a `SelectField`. */
  export interface SelectFieldOption {
    readonly value: string
    readonly label: string
    readonly disabled?: boolean
  }

  /** `SelectField`'s props: its trigger carries `id` (as `data-select-field`) and `label` (as `aria-label`). */
  export interface SelectFieldProps {
    readonly id: string
    readonly label: string
    readonly value: string
    readonly options: ReadonlyArray<SelectFieldOption>
    readonly disabled?: boolean
    readonly placeholder?: string
    readonly wide?: boolean
  }

  /** The one event a pick sends. */
  export const SelectFieldEvents: UiSchema.TaggedEnum<{
    readonly Changed: Schema.TaggedStruct<'Changed', { readonly value: typeof Schema.String }>
  }>
  export type SelectFieldEvents = typeof SelectFieldEvents.Type

  /** The page's one select (ui-kit's `Select`, drawn as the app draws its controls): a component named `SelectField`. */
  export const SelectField: Component.Mountable<SelectFieldProps, SelectFieldEvents>

  /** The select's own classes, for a control that draws the same field another way (`selectFieldClasses`). */
  export const selectFieldClasses: Readonly<Record<'trigger' | 'value' | 'chevron', string>>
}

declare module '@notrecode/threads/projects' {
  import type { OperationDef } from '@notrecode/kernel/operation'

  /** A folder threads run in (`KnownProject` in plugins/threads/src/projects-contracts.ts). */
  export interface KnownProject {
    readonly path: string
    readonly name: string
    readonly addedAt: number | null
    readonly lastUsedAt: number
    readonly threads: number
    readonly position: number | null
  }

  /** The threads plugin could not read or write its store (`ThreadsStorageFailure` in plugins/threads/src/contracts.ts). */
  export interface ThreadsStorageFailure {
    readonly _tag: 'ThreadsStorageFailure'
    readonly message: string
    readonly hint: string
  }

  /** `projects.list`: the folders threads run in, newest use first. */
  export const projectsList: OperationDef<Readonly<Record<string, never>>, { readonly projects: ReadonlyArray<KnownProject> }, ThreadsStorageFailure, 'query'>
}
