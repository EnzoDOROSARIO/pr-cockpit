/**
 * The NOTREcode modules a plugin file imports at runtime. They are not on npm: the installation answers each import with
 * the copy it runs (NOTREcode docs/guide/plugin-author.md §1, `packages/runtime/src/plugin-api-modules.ts`), writing
 * shims into `plugin/node_modules/` when it loads the plugin. These declarations type the part this repository uses,
 * copied from NOTREcode at 02f47cb42 (the installed 0.0.3); update them with the host when a signature moves.
 */

declare module '@notrecode/kernel' {
  import type { Effect, Scope } from 'effect'

  /** One contribution to an operation (an `impl`, `around`, `finalize`…), opaque to a plugin. */
  export interface Contribution {
    readonly operationId: string
  }
  /** A contribution applied to every operation a selector picks (what `whenLoaded` returns). */
  export interface EachContribution {
    readonly _tag?: 'EachContribution'
  }

  export interface Plugin<R = never> {
    readonly id: string
    readonly version: string
    readonly setup: Effect.Effect<ReadonlyArray<Contribution | EachContribution>, unknown, Scope.Scope | R>
  }

  /** Infers the services setup needs; `Scope` is provided by the kernel. */
  export const definePlugin: <R = never>(plugin: {
    readonly id: string
    readonly version: string
    readonly setup: Effect.Effect<ReadonlyArray<Contribution | EachContribution>, unknown, R>
  }) => Plugin<Exclude<R, Scope.Scope>>
}

declare module '@notrecode/runtime-contracts/ui' {
  import type { EachContribution } from '@notrecode/kernel'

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
    readonly source: UiSource
  }

  export type UiContribution = PanelKind

  export const contributeUi: (options: { readonly plugin: string; readonly entries: ReadonlyArray<UiContribution>; readonly part?: string }) => EachContribution
}

declare module '@notrecode/docklayout/serve-ui' {
  import type { EachContribution } from '@notrecode/kernel'
  import type { Effect, Scope } from 'effect'

  /** Serves the plugin's own `ui/` folder (`.js`, `.mjs`, `.css`, `.html`) through the `ui.module` operation. */
  export const serveUiFolder: (options: { readonly plugin: string; readonly root: string | undefined }) => Effect.Effect<EachContribution, never, Scope.Scope>
}
