export interface RawDanmakuItem {
  p: string
  m: string
}

export interface EpisodeArchiveEnvelope {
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

export interface ArchiveSettings {
  localCacheEnabled: boolean
  r2Enabled: boolean
  r2Url: string
  r2Token: string
  r2Gzip: boolean
  r2CooldownHours: number
}

const SETTINGS_KEY = 'k-player-danmaku-archive-settings-v1'
const UPLOADED_MAP_KEY = 'k-player-danmaku-r2-uploaded-v1'
const IDB_NAME = 'agefans-danmaku-cache'
const IDB_VERSION = 1
const IDB_STORE = 'episodes'

export const DEFAULT_ARCHIVE_SETTINGS: ArchiveSettings = {
  localCacheEnabled: true,
  r2Enabled: false,
  r2Url: '',
  r2Token: '',
  r2Gzip: true,
  r2CooldownHours: 24,
}

// 直接读写油猴存储，避免 src/utils/storage.ts 的 gm.setItem 把 Token 镜像到网页 localStorage
function gmRead<T>(key: string, fallback: T): T {
  try {
    if (typeof GM_getValue !== 'undefined') {
      const value = GM_getValue(key)
      if (value !== undefined && value !== null) return value as T
    }
  } catch {
    // ignore
  }
  return fallback
}

function gmWrite(key: string, value: unknown): void {
  try {
    if (typeof GM_setValue !== 'undefined') {
      GM_setValue(key, value)
    }
  } catch {
    // ignore
  }
}

export function getArchiveSettings(): ArchiveSettings {
  const saved = gmRead<Partial<ArchiveSettings>>(SETTINGS_KEY, {})
  const cooldown = Number(saved.r2CooldownHours)
  return {
    localCacheEnabled:
      typeof saved.localCacheEnabled === 'boolean'
        ? saved.localCacheEnabled
        : DEFAULT_ARCHIVE_SETTINGS.localCacheEnabled,
    r2Enabled:
      typeof saved.r2Enabled === 'boolean'
        ? saved.r2Enabled
        : DEFAULT_ARCHIVE_SETTINGS.r2Enabled,
    r2Url: typeof saved.r2Url === 'string' ? saved.r2Url.trim() : '',
    r2Token: typeof saved.r2Token === 'string' ? saved.r2Token.trim() : '',
    r2Gzip:
      typeof saved.r2Gzip === 'boolean'
        ? saved.r2Gzip
        : DEFAULT_ARCHIVE_SETTINGS.r2Gzip,
    r2CooldownHours:
      Number.isFinite(cooldown) && cooldown >= 0
        ? cooldown
        : DEFAULT_ARCHIVE_SETTINGS.r2CooldownHours,
  }
}

export function saveArchiveSettings(settings: ArchiveSettings): void {
  gmWrite(SETTINGS_KEY, {
    ...settings,
    r2Url: settings.r2Url.trim().replace(/\/+$/, ''),
    r2Token: settings.r2Token.trim(),
  })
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
  envelope: EpisodeArchiveEnvelope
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
  envelope: EpisodeArchiveEnvelope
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
): Promise<EpisodeArchiveEnvelope | undefined> {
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

async function gzipJson(text: string): Promise<Blob | null> {
  try {
    if (typeof CompressionStream === 'undefined') return null
    const stream = new Blob([text], { type: 'application/json' })
      .stream()
      .pipeThrough(new CompressionStream('gzip'))
    return await new Response(stream).blob()
  } catch {
    return null
  }
}

function normalizeBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return trimmed
  } catch {
    return null
  }
}

function getUploadedMap(): Record<string, number> {
  return gmRead<Record<string, number>>(UPLOADED_MAP_KEY, {})
}

function markUploaded(episodeId: string): void {
  const map = getUploadedMap()
  map[String(episodeId)] = Date.now()
  gmWrite(UPLOADED_MAP_KEY, map)
}

export interface UploadResult {
  ok: boolean
  skipped?: boolean
  key?: string
  size?: number
  format?: string
  message: string
}

export async function uploadEpisodeToR2(
  envelope: EpisodeArchiveEnvelope,
  opts?: { force?: boolean; settings?: ArchiveSettings }
): Promise<UploadResult> {
  const settings = opts?.settings || getArchiveSettings()
  if (!opts?.force && !settings.r2Enabled) {
    return { ok: true, skipped: true, message: 'R2 归档未启用' }
  }

  const baseUrl = normalizeBaseUrl(settings.r2Url)
  if (!baseUrl) {
    return { ok: false, message: 'Worker 地址无效' }
  }
  if (!settings.r2Token) {
    return { ok: false, message: '缺少鉴权 Token' }
  }

  const episodeId = String(envelope.episode.id)
  if (!/^\d+$/.test(episodeId)) {
    return { ok: false, message: `无效 episodeId: ${episodeId}` }
  }

  if (!opts?.force && settings.r2CooldownHours > 0) {
    const lastTs = getUploadedMap()[episodeId]
    const cooldownMs = settings.r2CooldownHours * 3600 * 1000
    if (lastTs && Date.now() - lastTs < cooldownMs) {
      return { ok: true, skipped: true, message: '冷却期内已跳过重复归档' }
    }
  }

  const jsonText = JSON.stringify(envelope)
  const gzipBlob = settings.r2Gzip ? await gzipJson(jsonText) : null
  const isGzip = Boolean(gzipBlob)

  const headers: Record<string, string> = {
    Authorization: `Bearer ${settings.r2Token}`,
    'Content-Type': 'application/json; charset=utf-8',
    'X-Fetched-At': envelope.fetchedAt,
    'X-Origin': envelope.origin,
    'X-Anime-Id': String(envelope.anime.id || ''),
    'X-Anime-Title': encodeURIComponent(envelope.anime.title || ''),
    'X-Episode-Title': encodeURIComponent(envelope.episode.title || ''),
    'X-Count': String(envelope.count),
  }
  if (isGzip) {
    headers['Content-Encoding'] = 'gzip'
  }

  const bodyData: Blob | string = gzipBlob || jsonText

  return new Promise((resolve) => {
    GM_xmlhttpRequest({
      method: 'PUT',
      url: `${baseUrl}/archive/episode/${episodeId}`,
      headers,
      data: bodyData as any,
      responseType: 'json',
      timeout: 30000,
      onload: (res: any) => {
        if (res.status >= 200 && res.status < 300) {
          markUploaded(episodeId)
          const resp = res.response || {}
          const kb = resp.size ? (resp.size / 1024).toFixed(1) : '?'
          resolve({
            ok: true,
            key: resp.key,
            size: resp.size,
            format: resp.format,
            message: `已归档至 R2（${kb} KB${isGzip ? '，gzip' : ''}）`,
          })
          return
        }
        const errMsg =
          res.response?.error || res.statusText || `HTTP ${res.status}`
        resolve({ ok: false, message: `归档失败：${errMsg}` })
      },
      onerror: () => resolve({ ok: false, message: '归档请求失败（网络或跨域权限被拒）' }),
      ontimeout: () => resolve({ ok: false, message: '归档请求超时' }),
    })
  })
}

export async function testR2Connection(
  settings: Pick<ArchiveSettings, 'r2Url' | 'r2Token'>
): Promise<{ ok: boolean; message: string }> {
  const baseUrl = normalizeBaseUrl(settings.r2Url)
  if (!baseUrl) return { ok: false, message: '请填写有效的 Worker 地址（https://...）' }
  if (!settings.r2Token.trim()) return { ok: false, message: '请填写鉴权 Token' }

  return new Promise((resolve) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url: `${baseUrl}/health`,
      headers: {
        Authorization: `Bearer ${settings.r2Token.trim()}`,
      },
      responseType: 'json',
      timeout: 15000,
      onload: (res: any) => {
        if (res.status === 200 && res.response?.ok) {
          resolve({ ok: true, message: '连接成功，鉴权通过' })
        } else if (res.status === 401) {
          resolve({ ok: false, message: '鉴权失败（401）：Token 不匹配' })
        } else {
          resolve({ ok: false, message: `连接异常：HTTP ${res.status}` })
        }
      },
      onerror: () => resolve({ ok: false, message: '请求失败：请检查域名、网络或油猴跨域授权' }),
      ontimeout: () => resolve({ ok: false, message: '连接超时' }),
    })
  })
}
