/** The texts of a recipe, from the bottom up, and the changes made to them. */
import { parseRecipe } from '../../effects'
import { longestText, maxTexts, mostLines, unshapedLetters, type Recipe, type Text } from '../../engine'

// One list for every recipe without a text, so that what is made from it stays as it was.
const none: readonly Text[] = []

export const textsOf = (recipe: Recipe): readonly Text[] => recipe.texts ?? none

/** A text as lists and names call it: by its first line. */
export const textLabel = ({ content }: Text): string => content.trim().split('\n')[0]! || 'Empty text'

export function withTexts(recipe: Recipe, texts: readonly Text[]): Recipe {
  const { texts: _, ...rest } = recipe
  return texts.length ? { ...rest, texts } : rest
}

/** A look keeps the texts that are there, unless it has its own. */
export const keepingTexts = (look: Recipe, now: Recipe): Recipe => (look.texts ? look : withTexts(look, textsOf(now)))

/** A text as it is added, outlined so that it shows on light and dark alike. */
export const newText = (x: number, y: number): Text =>
  parseRecipe({ version: 1, style: { id: 'ascii' }, texts: [{ content: 'Your text', x, y, outline: {} }] }).texts![0]!

export const addedText = (recipe: Recipe, text: Text, at = textsOf(recipe).length): Recipe =>
  textsOf(recipe).length < maxTexts ? withTexts(recipe, textsOf(recipe).toSpliced(at, 0, text)) : recipe

export const removedText = (recipe: Recipe, index: number): Recipe => withTexts(recipe, textsOf(recipe).toSpliced(index, 1))

export function movedText(recipe: Recipe, from: number, to: number): Recipe {
  const texts = [...textsOf(recipe)]
  if (from === to || !texts[from] || !texts[to]) return recipe
  texts.splice(to, 0, ...texts.splice(from, 1))
  return withTexts(recipe, texts)
}

export const changedText = (recipe: Recipe, index: number, part: Partial<Text>): Recipe =>
  withTexts(
    recipe,
    textsOf(recipe).map((text, i) => {
      if (i !== index) return text
      const next = { ...text, ...part }
      // A text in the photo is part of the picture, which the effects are applied to.
      return next.into ? { ...next, effects: true } : next
    }),
  )

/** What was typed, as far as a text can hold it, and the letters of it that none can. */
export function typed(value: string): { content: string; refused: string[] } {
  const given = value.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[^\P{Cc}\n]/gu, '').normalize('NFC')
  const refused = unshapedLetters(given)
  const kept = [...given].filter((letter) => !refused.includes(letter)).slice(0, longestText)
  return { content: kept.join('').split('\n').slice(0, mostLines).join('\n'), refused }
}
