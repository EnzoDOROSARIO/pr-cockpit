/**
 * Test stand-in for `@notrecode/kernel/operation`, which NOTREcode provides only inside its own process (vitest.config.ts
 * maps the specifier here). It carries the one export the plugin's contracts import: `defineOperation`, which in the
 * kernel (`packages/kernel/src/operation.ts`) returns its definition unchanged. Its types come from types/notrecode-host.d.ts.
 */
import type { Kind, OperationDef } from '@notrecode/kernel/operation'

export const defineOperation = <I, O, E = never, K extends Kind = Kind>(def: OperationDef<I, O, E, K>): OperationDef<I, O, E, K> => def
