// The colours that wl uses in a person's own terminal. Each one has a single meaning.
import { styleText } from 'node:util'

/** Colour has four meanings, and bold makes something easy to find. */
const STYLES = {
  right: 'green',
  needs: 'yellow',
  wrong: 'red',
  secondary: 'dim',
  strong: 'bold',
} as const

export type Style = keyof typeof STYLES

/**
 * A text with the colour of its meaning. Whoever calls it already knows that the terminal has
 * colours.
 */
export const styled = (style: Style, text: string) =>
  // Whoever asks has already decided that the text goes to a terminal with colours.
  styleText(STYLES[style], text, { validateStream: false })
