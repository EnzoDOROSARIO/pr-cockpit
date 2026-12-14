import { createCss } from 'yumcss/css'
import { prCockpitPreset } from './preset.ts'

export const css = createCss(prCockpitPreset, { tokenVariableNames: 'authored' })
