import { Schema } from 'effect'

export const PullRequestImageMediaType = Schema.Literals(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml'])
export type PullRequestImageMediaType = typeof PullRequestImageMediaType.Type

export const PullRequestImageRef = Schema.Struct({
  subjectId: Schema.NullOr(Schema.NonEmptyString.check(Schema.isMaxLength(200))),
  address: Schema.NonEmptyString.check(Schema.isMaxLength(8000)),
})
export type PullRequestImageRef = typeof PullRequestImageRef.Type

export interface PullRequestImage {
  readonly mediaType: PullRequestImageMediaType
  readonly bytes: Uint8Array
}
