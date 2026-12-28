export interface RawDanmakuItem {
  p: string
  m: string
}

export interface CachedEpisode {
  v: 1
  fetchedAt: string
  origin: 'ddp-worker' | 'local-xml'
  anime: {
    id: string
    title: string
  }
  episode: {
    id: string
    title: string
  }
  count: number
  comments: RawDanmakuItem[]
}

// 沿用原设置键，保留现有用户的本地缓存开关。
const SETTINGS_KEY = 'k-player-danmaku-archive-settings-v1'
const IDB_NAME = 'agefans-danmaku-cache'
const IDB_VERSION = 1
const IDB_STORE = 'episodes'

export function isLocalCacheEnabled(): boolean {
  try {
    const saved = GM_getValue<{ localCacheEnabled?: boolean }>(SETTINGS_KEY)
    return saved?.localCacheEnabled !== false
  } catch {
    return true
  }
}

export function setLocalCacheEnabled(localCacheEnabled: boolean): void {
  GM_setValue(SETTINGS_KEY, { localCacheEnabled })
}

export function formatLocalTime(iso?: string): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`
}

interface CacheRecord {
  episodeId: string
  fetchedAt: string
  envelope: CachedEpisode
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(IDB_NAME, IDB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'episodeId' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

export async function saveLocalEpisodeCache(
  envelope: CachedEpisode
): Promise<boolean> {
  const db = await openDB()
  if (!db) return false
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      const record: CacheRecord = {
        episodeId: String(envelope.episode.id),
        fetchedAt: envelope.fetchedAt,
        envelope,
      }
      tx.objectStore(IDB_STORE).put(record)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function getLocalEpisodeCache(
  episodeId: string
): Promise<CachedEpisode | undefined> {
  const db = await openDB()
  if (!db) return undefined
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(String(episodeId))
      req.onsuccess = () => {
        const record = req.result as CacheRecord | undefined
        resolve(record?.envelope)
      }
      req.onerror = () => resolve(undefined)
    } catch {
      resolve(undefined)
    }
  })
}

export async function getLocalCacheStats(): Promise<{
  count: number
  latestFetchedAt?: string
}> {
  const db = await openDB()
  if (!db) return { count: 0 }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).getAll()
      req.onsuccess = () => {
        const rows = (req.result as CacheRecord[]) || []
        let latest: string | undefined
        for (const row of rows) {
          if (row.fetchedAt && (!latest || row.fetchedAt > latest)) {
            latest = row.fetchedAt
          }
        }
        resolve({ count: rows.length, latestFetchedAt: latest })
      }
      req.onerror = () => resolve({ count: 0 })
    } catch {
      resolve({ count: 0 })
    }
  })
}

export async function clearLocalEpisodeCache(): Promise<boolean> {
  const db = await openDB()
  if (!db) return false
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).clear()
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}
