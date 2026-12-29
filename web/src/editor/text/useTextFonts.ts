import { useEffect, useState } from 'react'
import type { Font } from 'opentype.js'
import { loadTextFont, type Text } from '../../engine'

const key = ({ font, weight }: Text) => `${font} ${weight}`

/** The font of each text, once it is loaded. */
export function useTextFonts(texts: readonly Text[]): (text: Text) => Font | undefined {
  const [fonts, setFonts] = useState<ReadonlyMap<string, Font>>(new Map())
  const wanted = texts.map(key).join()
  useEffect(() => {
    for (const text of texts) {
      if (fonts.has(key(text))) continue
      loadTextFont(text.font, text.weight).then(
        (font) => setFonts((now) => new Map(now).set(key(text), font)),
        (error: unknown) => console.warn('The font of a text could not be loaded', error),
      )
    }
  }, [wanted])
  return (text) => fonts.get(key(text))
}
