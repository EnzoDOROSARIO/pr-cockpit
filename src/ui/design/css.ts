import { createCss } from 'yumcss/css'
import { prCockpitPreset } from './preset.ts'

/**
 * The one css instance of this plugin's views. `scripts/build-ui.ts` folds every `css.class()` call into class names
 * at build time, so no style runtime ships. Authored token names make each atom read the host's `--notre-*` variables.
 */
export const css = createCss(prCockpitPreset, { tokenVariableNames: 'authored' })
