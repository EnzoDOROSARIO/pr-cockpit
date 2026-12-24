import { Schema } from 'effect'

export const PullRequestImageMediaType = Schema.Literals(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml'])
export type PullRequestImageMediaType = typeof PullRequestImageMediaType.Type

export const PullRequestImageText = Schema.TaggedUnion({
  Description: {},
  Remark: { id: Schema.NonEmptyString.check(Schema.isMaxLength(200)) },
})
export type PullRequestImageText = typeof PullRequestImageText.Type

export const PullRequestImageRef = Schema.Struct({
  text: PullRequestImageText,
  address: Schema.NonEmptyString.check(Schema.isMaxLength(8000)),
})
export type PullRequestImageRef = typeof PullRequestImageRef.Type

export const PullRequestImageRefusal = Schema.Literals(['address', 'redirects', 'status', 'size', 'type', 'time', 'network'])
export type PullRequestImageRefusal = typeof PullRequestImageRefusal.Type

export const PullRequestImageUnavailableReason = Schema.Literals(['missing', ...PullRequestImageRefusal.literals])
export type PullRequestImageUnavailableReason = typeof PullRequestImageUnavailableReason.Type

export interface PullRequestImage {
  readonly mediaType: PullRequestImageMediaType
  readonly bytes: Uint8Array
}

export type PullRequestImageResult =
  | { readonly _tag: 'Found'; readonly image: PullRequestImage }
  | { readonly _tag: 'Unavailable'; readonly reason: PullRequestImageUnavailableReason }
