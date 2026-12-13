import { useEffect, useState } from 'react'

export type Route =
  | { name: 'library' }
  | { name: 'new' }
  | { name: 'edit'; id: string }
  | { name: 'learn'; id: string }

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#\/?/, '')
  const [a, b] = h.split('/')
  if (a === 'new') return { name: 'new' }
  if (a === 'edit' && b) return { name: 'edit', id: decodeURIComponent(b) }
  if (a === 'learn' && b) return { name: 'learn', id: decodeURIComponent(b) }
  return { name: 'library' }
}

export function navigate(path: string) {
  window.location.hash = path
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

/** Hand-off for freshly imported cards between the import panel and the editor. */
import type { Card } from '../types'
export const draft: { title: string; cards: Card[]; termLang?: string; defLang?: string } = { title: '', cards: [] }
