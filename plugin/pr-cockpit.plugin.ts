import { serveUiFolder } from '@notrecode/docklayout/serve-ui'
import { definePlugin } from '@notrecode/kernel'
import { contributeUi } from '@notrecode/runtime-contracts/ui'
import { Effect } from 'effect'

/**
 * PR Cockpit, as NOTREcode loads it: a `pr-cockpit.hello` panel kind whose body is the prebuilt Effect UI island in
 * `ui/hello-chef.js` (built from `src/ui/hello-chef.ts` by `node --run build`), with its YumCSS atoms in
 * `ui/hello-chef.css`. `serveUiFolder` answers `ui.module` for this plugin's `ui/` folder, so the web app needs no change.
 *
 * Only NOTREcode's own modules are imported here: the installation provides them (and `effect`) at load time.
 */
export default definePlugin({
  id: 'pr-cockpit',
  version: '0.1.0',
  setup: Effect.gen(function* () {
    return [
      yield* serveUiFolder({ plugin: 'pr-cockpit', root: import.meta.dirname }),
      contributeUi({
        plugin: 'pr-cockpit',
        entries: [
          {
            _tag: 'PanelKind',
            plugin: 'pr-cockpit',
            id: 'pr-cockpit.hello',
            title: 'PR Cockpit',
            description: 'Says hello to the chef.',
            icon: 'panel',
            multiple: false,
            source: { _tag: 'Island', module: 'pr-cockpit/ui/hello-chef', path: 'ui/hello-chef.js', style: 'ui/hello-chef.css' },
          },
        ],
      }),
    ]
  }),
})
