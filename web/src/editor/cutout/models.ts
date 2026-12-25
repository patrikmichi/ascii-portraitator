import { useCallback, useEffect, useState } from 'react'
import { localApi, tokenKey, userProviders, type LocalApi, type MaskProvider } from '../../masking'

/** The models beside the built-in one: those added here, and what the local app offers. */
export function useModels() {
  const [added, setAdded] = useState<readonly MaskProvider[]>([])
  const [local, setLocal] = useState<LocalApi>()

  const reload = useCallback(async () => {
    try {
      setAdded(await userProviders())
    } catch (error) {
      console.warn('The added models cannot be read', error)
    }
  }, [])

  useEffect(() => void reload(), [reload])
  // The token marks a page that the local app has served. A static site has no server to ask.
  const served = sessionStorage.getItem(tokenKey) !== null
  useEffect(() => {
    if (served) void localApi().then(setLocal)
  }, [served])

  return { added, local, reload }
}
