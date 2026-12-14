/**
 * Test stand-in for `@notrecode/web-plugin/client` (NOTREcode `packages/web-plugin/src/client.ts` at 5996f265b): the
 * `KernelClient` service tag, under the host's key. Tests provide it with `makeFakeKernelClient`
 * (src/views/testing/fake-kernel-client.ts); its types come from types/notrecode-host.d.ts.
 */
import type { TransportClient } from '@notrecode/web-plugin/client'
import { Context } from 'effect'

/** The host's existing connection. */
export class KernelClient extends Context.Service<KernelClient, TransportClient>()('notrecode/web/KernelClient') {}
