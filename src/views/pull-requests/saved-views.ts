import { Schema } from 'effect'
import { PullRequestListParams, pullRequestListArgsKey, pullRequestListArgsOf } from './pull-request-list-params.ts'

export const SavedView = Schema.Struct({ id: Schema.String, name: Schema.String, params: PullRequestListParams })
export type SavedView = typeof SavedView.Type

export const SAVED_VIEW_NAME_MAX_LENGTH = 80

const sameViewSettings = (left: PullRequestListParams, right: PullRequestListParams): boolean =>
  left.sort === right.sort && pullRequestListArgsKey(pullRequestListArgsOf(left)) === pullRequestListArgsKey(pullRequestListArgsOf(right))

export interface SelectedView {
  readonly view: SavedView
  readonly modified: boolean
}

export const selectedViewOf = (views: ReadonlyArray<SavedView>, pickedId: string | null, params: PullRequestListParams): SelectedView | null => {
  const view = views.find(each => each.id === pickedId) ?? views.find(each => sameViewSettings(each.params, params))
  return view === undefined ? null : { view, modified: !sameViewSettings(view.params, params) }
}

export const viewNameProblem = (views: ReadonlyArray<SavedView>, name: string, renamedId: string | null): string | null => {
  const wanted = name.trim()
  if (wanted === '') {
    return 'Enter a name for this view.'
  }
  if (wanted.length > SAVED_VIEW_NAME_MAX_LENGTH) {
    return `A view name has at most ${SAVED_VIEW_NAME_MAX_LENGTH} characters.`
  }
  return views.some(view => view.id !== renamedId && view.name.trim().toLowerCase() === wanted.toLowerCase()) ? 'A view with this name already exists.' : null
}

export const suggestedViewName = (params: PullRequestListParams): string => (params.involvement === 'reviewing' ? 'PRs Requesting My Review' : '')

export const SavedViewsChange = Schema.Union([
  Schema.TaggedStruct('Add', SavedView.fields),
  Schema.TaggedStruct('Update', { id: Schema.String, params: PullRequestListParams }),
  Schema.TaggedStruct('Rename', { id: Schema.String, name: Schema.String }),
  Schema.TaggedStruct('Delete', { id: Schema.String }),
])
export type SavedViewsChange = typeof SavedViewsChange.Type

export const SavedViewsOutcome = Schema.Union([
  Schema.TaggedStruct('Changed', { views: Schema.Array(SavedView) }),
  Schema.TaggedStruct('NameRefused', { views: Schema.Array(SavedView) }),
  Schema.TaggedStruct('ViewMissing', { views: Schema.Array(SavedView) }),
])
export type SavedViewsOutcome = typeof SavedViewsOutcome.Type

export const changeViews = (storedViews: ReadonlyArray<SavedView>, change: SavedViewsChange): SavedViewsOutcome => {
  switch (change._tag) {
    case 'Add':
      return viewNameProblem(storedViews, change.name, null) === null
        ? { _tag: 'Changed', views: [...storedViews, { id: change.id, name: change.name.trim(), params: change.params }] }
        : { _tag: 'NameRefused', views: storedViews }
    case 'Update':
      return storedViews.some(view => view.id === change.id)
        ? { _tag: 'Changed', views: storedViews.map(view => (view.id === change.id ? { ...view, params: change.params } : view)) }
        : { _tag: 'ViewMissing', views: storedViews }
    case 'Rename':
      if (!storedViews.some(view => view.id === change.id)) {
        return { _tag: 'ViewMissing', views: storedViews }
      }
      return viewNameProblem(storedViews, change.name, change.id) === null
        ? { _tag: 'Changed', views: storedViews.map(view => (view.id === change.id ? { ...view, name: change.name.trim() } : view)) }
        : { _tag: 'NameRefused', views: storedViews }
    case 'Delete':
      return { _tag: 'Changed', views: storedViews.filter(view => view.id !== change.id) }
  }
}
