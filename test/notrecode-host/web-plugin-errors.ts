/**
 * Test stand-in for `@notrecode/web-plugin/errors` (NOTREcode `packages/web-plugin/src/errors.ts` at f71c533d0), copied
 * as the host writes it so a test sees the words the page shows for a failed call.
 */
import { Option, Schema } from 'effect'

const ErrorShape = Schema.Struct({
  _tag: Schema.String,
  message: Schema.optionalKey(Schema.String),
  hint: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.String),
})

const remedies: ReadonlyMap<string, string> = new Map(
  Object.entries({
    Disconnected: 'the connection dropped; retry when the dot turns green',
    Unauthenticated: 'the session ended — open a fresh link from `notre web login` on the host',
    TransportError: 'the connection dropped; retry when the dot turns green',
    RunNotFound: 'send a new message, or ⌘K › Traces to see how it ended',
    AgentModelMissing: 'no model is connected yet — add an AI account, or run notre setup on the host',
    OperationDenied: 'this install does not allow it; ask the owner to expose it, or ⌘K › Traces to see the refusal',
    BudgetExceeded: 'resume it from the budget chip',
  }),
)

const nextStep = 'retry, or ⌘K › Traces to see why'

/** A failed call in the page's words: the line to draw, and the wire tag kept apart. */
export interface DescribedError {
  readonly text: string
  readonly tag: string
}

const unfiled: DescribedError = { text: 'Request failed; retry, or reload the page.', tag: '' }

/** A failed operation in the words of the page: what happened, then one step this page can take. */
export const explainError = (error: unknown): DescribedError => {
  const decoded = Schema.decodeUnknownOption(ErrorShape)(error)
  if (Option.isNone(decoded)) {
    return unfiled
  }
  const { _tag: tag, hint } = decoded.value
  const first = [decoded.value.message, decoded.value.reason].find(candidate => candidate !== undefined && candidate.trim() !== '')?.trim()
  const said = first === undefined || first === 'failed' ? '' : first
  const step = remedies.get(tag) ?? (hint?.trim() === '' ? undefined : hint?.trim())
  if (said === '') {
    return { text: step ?? `Something went wrong — ${nextStep}`, tag }
  }
  return { text: step === undefined ? `${said} — ${nextStep}` : `${said} — ${step}`, tag }
}

/** The one line a failure shows. */
export const describeError = (error: unknown): string => explainError(error).text
