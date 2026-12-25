import { useState } from 'react'

export type Theme = 'dark' | 'light'

/** Also read by the script in index.html, before the first paint. */
export const themeKey = 'portraitator-theme'

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.classList.toggle('dark', next === 'dark')
    try {
      localStorage.setItem(themeKey, next)
    } catch {
      // Without storage the choice lasts for this visit.
    }
    setTheme(next)
  }
  return { theme, toggle }
}
