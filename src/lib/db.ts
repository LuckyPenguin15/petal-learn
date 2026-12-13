import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { LearnSettings, SetProgress, StudySet } from '../types'
import { DEFAULT_SETTINGS } from '../types'

interface PetalDB extends DBSchema {
  sets: { key: string; value: StudySet }
  progress: { key: string; value: SetProgress }
  kv: { key: string; value: unknown }
}

let dbp: Promise<IDBPDatabase<PetalDB>> | null = null

function db() {
  if (!dbp) {
    dbp = openDB<PetalDB>('petal-learn', 1, {
      upgrade(d) {
        d.createObjectStore('sets', { keyPath: 'id' })
        d.createObjectStore('progress', { keyPath: 'setId' })
        d.createObjectStore('kv')
      },
    })
  }
  return dbp
}

export async function listSets(): Promise<StudySet[]> {
  const all = await (await db()).getAll('sets')
  return all.sort((a, b) => (b.lastStudiedAt ?? b.updatedAt) - (a.lastStudiedAt ?? a.updatedAt))
}

export async function getSet(id: string) {
  return (await db()).get('sets', id)
}

export async function saveSet(set: StudySet) {
  await (await db()).put('sets', set)
}

export async function deleteSet(id: string) {
  const d = await db()
  const tx = d.transaction(['sets', 'progress'], 'readwrite')
  await Promise.all([tx.objectStore('sets').delete(id), tx.objectStore('progress').delete(id), tx.done])
}

export async function getProgress(setId: string): Promise<SetProgress> {
  return (await (await db()).get('progress', setId)) ?? { setId, session: null, lifetime: {} }
}

export async function saveProgress(p: SetProgress) {
  await (await db()).put('progress', p)
}

export async function listProgress(): Promise<SetProgress[]> {
  return (await db()).getAll('progress')
}

export async function getSettings(): Promise<LearnSettings> {
  const s = (await (await db()).get('kv', 'settings')) as Partial<LearnSettings> | undefined
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) }
}

export async function saveSettings(s: LearnSettings) {
  await (await db()).put('kv', s, 'settings')
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}
