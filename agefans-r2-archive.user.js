// ==UserScript==
// @name         agefans 弹幕 R2 归档联动插件
// @namespace    https://github.com/bydbot/agefans-r2-archive
// @icon         https://www.age.tv/favicon.ico
// @version      1.0.1
// @description  配套 agefans-enhance 原版和触屏版，监听已加载剧集，复用上游缓存拉取弹幕，自动归档至私有 Cloudflare R2，支持导出 XML。
// @author       bydbot
// @include      https://www.age.tv/*
// @include      https://www.agefans.*
// @include      https://www.agedm.*
// @include      http*://www.bimiacg*.net*
// @include      https://pro.ascepan.top/*
// @include      https://jx.ejtsyc.com*
// @include      https://jx.wuzhoupai.com*
// @include      https://yyds.wuzhoupai.com*
// @include      https://danmu.yhdmjx.com/*
// @include      https://*.sp-flv.com*
// @include      https://*43.240.74.134*
// @include      https://*43.240.156.118*
// @include      https://www.cycani.org/*
// @include      https://next.xifanacg.com/*
// @include      https://www.anime1.me/*
// @include      https://anime1.me/*
// @include      https://*.girigirilove.com/*
// @include      https://play.girigirilove.top/*
// @include      https://giri.moemoekyu.com/*
// @include      https://www.tucao.my/*
// @include      https://ironkinoko.github.io/agefans-enhance/*
// @run-at       document-end
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      agefans-ddp-danmaku.plana.love
// @connect      danmaku.225421520.xyz
// @license      MIT
// @downloadURL  https://raw.githubusercontent.com/bydbot/agefans-enhance/r2-archive/agefans-r2-archive.user.js
// @updateURL    https://raw.githubusercontent.com/bydbot/agefans-enhance/r2-archive/agefans-r2-archive.user.js
// ==/UserScript==

;(function () {
  'use strict'

  const UPSTREAM_BASE = 'https://agefans-ddp-danmaku.plana.love'
  const SETTINGS_KEY = 'agefans-r2-ext-settings-v1'
  const UPLOADED_MAP_KEY = 'agefans-r2-ext-uploaded-v1'

  const DEFAULT_SETTINGS = {
    r2Enabled: false,
    r2Url: '',
    r2Token: '',
    r2Gzip: true,
    r2CooldownHours: 24,
  }

  let currentEnvelope = null
  let lastHandledEpisodeId = ''
  const pendingEpisodeIds = new Set()
  let styleInjected = false

  function gmRead(key, fallback) {
    try {
      const value = GM_getValue(key)
      if (value !== undefined && value !== null) return value
    } catch {
      // ignore
    }
    return fallback
  }

  function gmWrite(key, value) {
    try {
      GM_setValue(key, value)
    } catch {
      // ignore
    }
  }

  function getSettings() {
    const saved = gmRead(SETTINGS_KEY, {})
    const cooldown = Number(saved.r2CooldownHours)
    return {
      r2Enabled: Boolean(saved.r2Enabled),
      r2Url: typeof saved.r2Url === 'string' ? saved.r2Url.trim() : '',
      r2Token: typeof saved.r2Token === 'string' ? saved.r2Token.trim() : '',
      r2Gzip:
        typeof saved.r2Gzip === 'boolean'
          ? saved.r2Gzip
          : DEFAULT_SETTINGS.r2Gzip,
      r2CooldownHours:
        Number.isFinite(cooldown) && cooldown >= 0
          ? cooldown
          : DEFAULT_SETTINGS.r2CooldownHours,
    }
  }

  function saveSettings(settings) {
    gmWrite(SETTINGS_KEY, {
      ...settings,
      r2Url: String(settings.r2Url || '').trim().replace(/\/+$/, ''),
      r2Token: String(settings.r2Token || '').trim(),
    })
  }

  function normalizeBaseUrl(raw) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '')
    if (!trimmed) return null
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
      return trimmed
    } catch {
      return null
    }
  }

  function makeCredKey(url, token) {
    return `${String(url || '').trim().replace(/\/+$/, '')}\n${String(
      token || ''
    ).trim()}`
  }

  function getUploadedMap() {
    return gmRead(UPLOADED_MAP_KEY, {})
  }

  function markUploaded(episodeId) {
    const map = getUploadedMap()
    map[String(episodeId)] = Date.now()
    gmWrite(UPLOADED_MAP_KEY, map)
  }

  function injectStyles() {
    if (styleInjected) return
    styleInjected = true
    const style = document.createElement('style')
    style.textContent = `
      .k-r2-ext-entry {
        cursor: pointer;
        transition: color 0.15s;
      }
      .k-r2-ext-entry:hover {
        color: var(--k-player-primary-color, #00b3ff);
      }
      .k-r2-ext-toast-wrap {
        position: fixed;
        left: 16px;
        bottom: 64px;
        z-index: 2147483646;
        display: flex;
        flex-direction: column;
        gap: 6px;
        pointer-events: none;
      }
      .k-r2-ext-toast {
        background: rgba(0, 0, 0, 0.72);
        color: #fff;
        font-size: 13px;
        line-height: 1.4;
        padding: 6px 12px;
        border-radius: 6px;
        backdrop-filter: blur(6px);
      }
      .k-r2-ext-modal {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(15, 23, 42, 0.45);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        color: #0f172a;
      }
      .k-r2-ext-dialog {
        width: 460px;
        max-width: 100%;
        background: #fff;
        border-radius: 12px;
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
        padding: 20px 22px 18px;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 12px;
        font-size: 14px;
      }
      .k-r2-ext-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .k-r2-ext-title {
        font-size: 16px;
        font-weight: 600;
      }
      .k-r2-ext-close {
        border: 0;
        background: transparent;
        font-size: 18px;
        cursor: pointer;
        color: #64748b;
        padding: 2px 8px;
        border-radius: 6px;
      }
      .k-r2-ext-close:hover {
        background: rgba(15, 23, 42, 0.08);
        color: #0f172a;
      }
      .k-r2-ext-section {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .k-r2-ext-check {
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
      }
      .k-r2-ext-check input {
        width: 16px;
        height: 16px;
        margin: 0;
      }
      .k-r2-ext-field {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .k-r2-ext-field > span {
        font-size: 12px;
        color: #475569;
      }
      .k-r2-ext-input {
        height: 34px;
        padding: 0 10px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 13px;
        color: #0f172a;
        background: #fff;
        box-sizing: border-box;
        width: 100%;
      }
      .k-r2-ext-input:focus {
        outline: none;
        border-color: #00b3ff;
      }
      .k-r2-ext-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .k-r2-ext-row .k-r2-ext-input {
        flex: 1;
        min-width: 0;
      }
      .k-r2-ext-inline {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .k-r2-ext-cooldown {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: #475569;
      }
      .k-r2-ext-cooldown .k-r2-ext-input {
        width: 72px;
        text-align: center;
      }
      .k-r2-ext-hint {
        font-size: 12px;
        line-height: 1.5;
        color: #64748b;
      }
      .k-r2-ext-status {
        min-height: 18px;
        font-size: 13px;
        color: #475569;
      }
      .k-r2-ext-status[data-type='ok'] {
        color: #16a34a;
      }
      .k-r2-ext-status[data-type='err'] {
        color: #dc2626;
      }
      .k-r2-ext-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        flex-wrap: wrap;
      }
      .k-r2-ext-btn {
        height: 34px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid #cbd5e1;
        background: #fff;
        color: #0f172a;
        font-size: 13px;
        cursor: pointer;
        white-space: nowrap;
      }
      .k-r2-ext-btn:hover:not(:disabled) {
        border-color: #00b3ff;
        color: #00b3ff;
      }
      .k-r2-ext-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .k-r2-ext-btn-primary {
        background: #00b3ff;
        border-color: #00b3ff;
        color: #fff;
      }
      .k-r2-ext-btn-primary:hover:not(:disabled) {
        color: #fff;
        opacity: 0.9;
      }
    `
    document.head.appendChild(style)
  }

  function showToast(message, ms = 3500) {
    injectStyles()
    const nativeContainer = document.getElementById('k-player-message')
    if (nativeContainer) {
      if (nativeContainer.children.length > 5) {
        nativeContainer.firstElementChild?.remove()
      }
      const el = document.createElement('div')
      el.className = 'k-player-message-item'
      el.textContent = message
      nativeContainer.appendChild(el)
      setTimeout(() => el.remove(), ms)
      return
    }

    let wrap = document.querySelector('.k-r2-ext-toast-wrap')
    if (!wrap) {
      wrap = document.createElement('div')
      wrap.className = 'k-r2-ext-toast-wrap'
      document.body.appendChild(wrap)
    }
    const el = document.createElement('div')
    el.className = 'k-r2-ext-toast'
    el.textContent = message
    wrap.appendChild(el)
    setTimeout(() => el.remove(), ms)
  }

  function fetchRawComments(episodeId) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `${UPSTREAM_BASE}/api/v2/comment/${episodeId}?chConvert=1&withRelated=true`,
        responseType: 'json',
        timeout: 20000,
        onload: (res) => {
          const data = res.response
          if (res.status !== 200 || !data || data.success === false) {
            return reject(
              new Error(data?.errorMessage || `HTTP ${res.status}`)
            )
          }
          if (!Array.isArray(data.comments)) {
            return reject(new Error('上游返回格式异常'))
          }
          resolve(data.comments.map((o) => ({ p: o.p, m: o.m })))
        },
        onerror: () => reject(new Error('拉取上游弹幕失败（网络或跨域被拒）')),
        ontimeout: () => reject(new Error('拉取上游弹幕超时')),
      })
    })
  }

  async function gzipJson(text) {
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

  async function uploadToR2(envelope, opts = {}) {
    const settings = opts.settings || getSettings()
    if (!opts.force && !settings.r2Enabled) {
      return { ok: true, skipped: true, message: 'R2 归档未启用' }
    }

    const baseUrl = normalizeBaseUrl(settings.r2Url)
    if (!baseUrl) return { ok: false, message: 'Worker 地址无效' }
    if (!settings.r2Token) return { ok: false, message: '缺少鉴权 Token' }

    const episodeId = String(envelope.episode.id)
    if (!/^\d+$/.test(episodeId)) {
      return { ok: false, message: `无效 episodeId: ${episodeId}` }
    }

    if (!opts.force && settings.r2CooldownHours > 0) {
      const lastTs = getUploadedMap()[episodeId]
      const cooldownMs = settings.r2CooldownHours * 3600 * 1000
      if (lastTs && Date.now() - lastTs < cooldownMs) {
        return { ok: true, skipped: true, message: 'R2 归档：冷却期内跳过' }
      }
    }

    const jsonText = JSON.stringify(envelope)
    const gzipBlob = settings.r2Gzip ? await gzipJson(jsonText) : null
    const isGzip = Boolean(gzipBlob)

    const headers = {
      Authorization: `Bearer ${settings.r2Token}`,
      'Content-Type': 'application/json; charset=utf-8',
      'X-Fetched-At': envelope.fetchedAt,
      'X-Origin': envelope.origin,
      'X-Anime-Id': String(envelope.anime.id || ''),
      'X-Anime-Title': encodeURIComponent(envelope.anime.title || ''),
      'X-Episode-Title': encodeURIComponent(envelope.episode.title || ''),
      'X-Count': String(envelope.count),
    }
    if (isGzip) headers['Content-Encoding'] = 'gzip'

    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: 'PUT',
        url: `${baseUrl}/archive/episode/${episodeId}`,
        headers,
        data: gzipBlob || jsonText,
        responseType: 'json',
        timeout: 30000,
        onload: (res) => {
          if (res.status >= 200 && res.status < 300) {
            markUploaded(episodeId)
            const resp = res.response || {}
            const kb = resp.size ? (resp.size / 1024).toFixed(1) : '?'
            resolve({
              ok: true,
              message: `已归档至 R2（${kb} KB${isGzip ? '，gzip' : ''}）`,
            })
            return
          }
          const errMsg =
            res.response?.error || res.statusText || `HTTP ${res.status}`
          resolve({ ok: false, message: `归档失败：${errMsg}` })
        },
        onerror: () =>
          resolve({ ok: false, message: '归档请求失败（网络或跨域被拒）' }),
        ontimeout: () => resolve({ ok: false, message: '归档请求超时' }),
      })
    })
  }

  function testConnection(settings) {
    const baseUrl = normalizeBaseUrl(settings.r2Url)
    if (!baseUrl) {
      return Promise.resolve({
        ok: false,
        message: '请填写有效的 Worker 地址（https://...）',
      })
    }
    if (!String(settings.r2Token || '').trim()) {
      return Promise.resolve({ ok: false, message: '请填写鉴权 Token' })
    }
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `${baseUrl}/health`,
        headers: { Authorization: `Bearer ${settings.r2Token.trim()}` },
        responseType: 'json',
        timeout: 15000,
        onload: (res) => {
          if (res.status === 200 && res.response?.ok) {
            resolve({ ok: true, message: '连接成功，鉴权通过' })
          } else if (res.status === 401) {
            resolve({ ok: false, message: '鉴权失败（401）：Token 不匹配' })
          } else {
            resolve({ ok: false, message: `连接异常：HTTP ${res.status}` })
          }
        },
        onerror: () =>
          resolve({
            ok: false,
            message: '请求失败：请检查域名、网络或油猴跨域授权',
          }),
        ontimeout: () => resolve({ ok: false, message: '连接超时' }),
      })
    })
  }

  function escapeXml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  }

  function exportEnvelopeAsXml(envelope) {
    const nowSec = Math.floor(Date.parse(envelope.fetchedAt) / 1000) || 0
    const lines = envelope.comments.map((c) => {
      const [time = '0', type = '1', color = '16777215', uid = '0'] =
        String(c.p || '').split(',')
      return `<d p="${time},${type},25,${color},${nowSec},0,${escapeXml(
        uid
      )},0">${escapeXml(c.m || '')}</d>`
    })
    const xml = `<?xml version="1.0" encoding="UTF-8"?><i><chatserver>agefans-r2-archive</chatserver><chatid>${envelope.episode.id}</chatid>${lines.join(
      ''
    )}</i>`
    const blob = new Blob([xml], { type: 'text/xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const safeTitle = `${envelope.anime.title || 'anime'}-${
      envelope.episode.title || envelope.episode.id
    }`.replace(/[\\/:*?"<>|]+/g, '_')
    a.href = url
    a.download = `${safeTitle}.xml`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function readSelection(form) {
    const animesEl = form.querySelector('#animes')
    const episodesEl = form.querySelector('#episodes')
    if (!episodesEl) return null

    const episodeId = String(episodesEl.value || '').trim()
    if (!/^\d+$/.test(episodeId)) return null

    const animeId = String(animesEl?.value || '').trim()
    const animeTitle =
      animesEl?.selectedOptions?.[0]?.textContent?.trim() || ''
    const episodeTitle =
      episodesEl.selectedOptions?.[0]?.textContent?.trim() || ''

    return { animeId, animeTitle, episodeId, episodeTitle }
  }

  function sameEpisode(a, b) {
    return a && b && a.animeId === b.animeId && a.episodeId === b.episodeId
  }

  function readLoadedEpisode() {
    if (!observedForm?.isConnected) return null
    return sameEpisode(loadedEpisode, readSelection(observedForm))
      ? loadedEpisode
      : null
  }

  async function fetchEpisodeEnvelope(meta) {
    const comments = await fetchRawComments(meta.episodeId)
    return {
      v: 1,
      fetchedAt: new Date().toISOString(),
      origin: 'ddp-worker',
      anime: { id: meta.animeId, title: meta.animeTitle },
      episode: { id: meta.episodeId, title: meta.episodeTitle },
      count: comments.length,
      comments,
    }
  }

  async function handleEpisodeLoaded(meta) {
    if (
      meta.episodeId === lastHandledEpisodeId ||
      pendingEpisodeIds.has(meta.episodeId)
    ) {
      return
    }
    const settings = getSettings()
    if (!settings.r2Enabled) {
      lastHandledEpisodeId = meta.episodeId
      if (!settings.r2Url || !settings.r2Token) {
        showToast('R2 归档未配置，可在「R2 归档」中设置')
      } else {
        showToast('R2 归档未启用')
      }
      return
    }
    if (!settings.r2Url || !settings.r2Token) {
      lastHandledEpisodeId = meta.episodeId
      showToast('R2 归档配置不完整（缺少地址或 Token）', 4000)
      return
    }

    // 冷却期内直接跳过，连上游 KV 请求都省掉
    if (settings.r2CooldownHours > 0) {
      const lastTs = getUploadedMap()[meta.episodeId]
      const cooldownMs = settings.r2CooldownHours * 3600 * 1000
      if (lastTs && Date.now() - lastTs < cooldownMs) {
        lastHandledEpisodeId = meta.episodeId
        showToast('R2 归档：冷却期内跳过', 2500)
        return
      }
    }

    pendingEpisodeIds.add(meta.episodeId)
    try {
      const envelope = await fetchEpisodeEnvelope(meta)
      currentEnvelope = envelope
      lastHandledEpisodeId = meta.episodeId

      const res = await uploadToR2(envelope, { settings })
      showToast(res.message, res.ok ? 3500 : 4500)
    } catch (err) {
      showToast(`R2 归档拉取失败：${err.message || err}`, 4500)
    } finally {
      pendingEpisodeIds.delete(meta.episodeId)
    }
  }

  function openSettingsModal() {
    injectStyles()
    document.querySelector('.k-r2-ext-modal')?.remove()

    const settings = getSettings()
    const hasMeta = Boolean(readLoadedEpisode())

    const overlay = document.createElement('div')
    overlay.className = 'k-r2-ext-modal'
    overlay.innerHTML = `
      <div class="k-r2-ext-dialog">
        <div class="k-r2-ext-header">
          <div class="k-r2-ext-title">弹幕 R2 归档设置（联动外挂）</div>
          <button type="button" class="k-r2-ext-close" aria-label="关闭">×</button>
        </div>
        <div class="k-r2-ext-section">
          <label class="k-r2-ext-check">
            <input type="checkbox" name="r2Enabled" />
            <span>启用 R2 自动归档上传（命中上游 KV 热缓存）</span>
          </label>
          <label class="k-r2-ext-field">
            <span>归档 Worker 地址</span>
            <input type="url" class="k-r2-ext-input" name="r2Url" placeholder="https://danmaku.225421520.xyz" autocomplete="off" />
          </label>
          <label class="k-r2-ext-field">
            <span>鉴权 Token</span>
            <div class="k-r2-ext-row">
              <input type="password" class="k-r2-ext-input" name="r2Token" placeholder="Bearer Token" autocomplete="off" />
              <button type="button" class="k-r2-ext-btn" data-id="toggle-token">显示</button>
            </div>
          </label>
          <div class="k-r2-ext-inline">
            <label class="k-r2-ext-check">
              <input type="checkbox" name="r2Gzip" />
              <span>启用 gzip 压缩</span>
            </label>
            <label class="k-r2-ext-cooldown">
              <span>冷却(小时)</span>
              <input type="number" class="k-r2-ext-input" name="r2CooldownHours" min="0" max="720" step="1" />
            </label>
          </div>
          <div class="k-r2-ext-hint">
            按集覆盖写入 R2，含拉取时间元数据；设置仅存油猴存储（不写入网页 localStorage）。启用时须先通过「测试连接」验证当前地址和 Token 才能保存。
          </div>
        </div>
        <div class="k-r2-ext-status" data-id="status"></div>
        <div class="k-r2-ext-actions">
          <button type="button" class="k-r2-ext-btn" data-id="export-xml" ${
            hasMeta ? '' : 'disabled'
          }>导出 XML</button>
          <button type="button" class="k-r2-ext-btn" data-id="test-conn">测试连接</button>
          <button type="button" class="k-r2-ext-btn" data-id="upload-now" ${
            hasMeta ? '' : 'disabled'
          }>归档当前集</button>
          <button type="button" class="k-r2-ext-btn k-r2-ext-btn-primary" data-id="save-settings">保存设置</button>
        </div>
      </div>
    `

    const $ = (sel) => overlay.querySelector(sel)
    const enabledEl = $('[name="r2Enabled"]')
    const urlEl = $('[name="r2Url"]')
    const tokenEl = $('[name="r2Token"]')
    const gzipEl = $('[name="r2Gzip"]')
    const cooldownEl = $('[name="r2CooldownHours"]')
    const statusEl = $('[data-id="status"]')
    const saveBtn = $('[data-id="save-settings"]')
    const toggleBtn = $('[data-id="toggle-token"]')

    enabledEl.checked = settings.r2Enabled
    urlEl.value = settings.r2Url
    tokenEl.value = settings.r2Token
    gzipEl.checked = settings.r2Gzip
    cooldownEl.value = String(settings.r2CooldownHours)

    let verifiedCredKey =
      settings.r2Enabled && settings.r2Url && settings.r2Token
        ? makeCredKey(settings.r2Url, settings.r2Token)
        : ''

    const setStatus = (text, type = 'info') => {
      statusEl.textContent = text
      statusEl.setAttribute('data-type', type)
    }

    const readForm = () => ({
      r2Enabled: enabledEl.checked,
      r2Url: urlEl.value.trim(),
      r2Token: tokenEl.value.trim(),
      r2Gzip: gzipEl.checked,
      r2CooldownHours: Math.max(0, Number(cooldownEl.value || 0)),
    })

    const isVerified = (form = readForm()) =>
      Boolean(
        form.r2Url &&
          form.r2Token &&
          makeCredKey(form.r2Url, form.r2Token) === verifiedCredKey
      )

    const updateSaveState = (showHint = false) => {
      const form = readForm()
      const blocked = form.r2Enabled && !isVerified(form)
      saveBtn.disabled = blocked
      if (showHint) {
        setStatus(
          blocked ? '请先通过「测试连接」验证当前地址和 Token 后再保存' : '',
          'info'
        )
      }
    }

    updateSaveState(false)
    urlEl.addEventListener('input', () => updateSaveState(true))
    tokenEl.addEventListener('input', () => updateSaveState(true))
    enabledEl.addEventListener('change', () => updateSaveState(true))

    const close = () => overlay.remove()
    $('.k-r2-ext-close').addEventListener('click', close)
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close()
    })
    overlay.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') close()
    })

    toggleBtn.addEventListener('click', () => {
      const isPwd = tokenEl.type === 'password'
      tokenEl.type = isPwd ? 'text' : 'password'
      toggleBtn.textContent = isPwd ? '隐藏' : '显示'
    })

    $('[data-id="test-conn"]').addEventListener('click', async (e) => {
      const btn = e.currentTarget
      const snapshot = readForm()
      btn.disabled = true
      setStatus('正在测试连接...', 'info')
      const res = await testConnection(snapshot)
      btn.disabled = false
      if (res.ok) {
        verifiedCredKey = makeCredKey(snapshot.r2Url, snapshot.r2Token)
        updateSaveState(false)
        setStatus(`${res.message}（可点击保存）`, 'ok')
      } else {
        if (makeCredKey(snapshot.r2Url, snapshot.r2Token) === verifiedCredKey) {
          verifiedCredKey = ''
        }
        updateSaveState(false)
        setStatus(res.message, 'err')
      }
    })

    async function ensureCurrentEnvelope() {
      const meta = readLoadedEpisode()
      if (!meta) throw new Error('当前未检测到已加载的剧集弹幕')
      if (
        currentEnvelope?.episode.id === meta.episodeId &&
        currentEnvelope.anime.id === meta.animeId
      ) {
        return currentEnvelope
      }
      const envelope = await fetchEpisodeEnvelope(meta)
      if (readLoadedEpisode() !== meta) {
        throw new Error('剧集已切换，请重试')
      }
      currentEnvelope = envelope
      return envelope
    }

    $('[data-id="upload-now"]').addEventListener('click', async (e) => {
      const btn = e.currentTarget
      btn.disabled = true
      setStatus('正在拉取并归档当前集...', 'info')
      try {
        const envelope = await ensureCurrentEnvelope()
        const res = await uploadToR2(envelope, {
          force: true,
          settings: readForm(),
        })
        setStatus(res.message, res.ok ? 'ok' : 'err')
      } catch (err) {
        setStatus(`归档失败：${err.message || err}`, 'err')
      } finally {
        btn.disabled = false
      }
    })

    $('[data-id="export-xml"]').addEventListener('click', async (e) => {
      const btn = e.currentTarget
      btn.disabled = true
      setStatus('正在生成 XML...', 'info')
      try {
        const envelope = await ensureCurrentEnvelope()
        exportEnvelopeAsXml(envelope)
        setStatus(`已导出 ${envelope.count} 条弹幕 XML`, 'ok')
      } catch (err) {
        setStatus(`导出失败：${err.message || err}`, 'err')
      } finally {
        btn.disabled = false
      }
    })

    saveBtn.addEventListener('click', () => {
      const form = readForm()
      if (form.r2Enabled && !isVerified(form)) {
        updateSaveState(true)
        return
      }
      saveSettings(form)
      setStatus('设置已保存', 'ok')
    })

    document.body.appendChild(overlay)
  }

  function injectEntryButton(form) {
    if (form.querySelector('.k-r2-ext-entry')) return
    injectStyles()
    const listSpan = form.querySelector('.open-danmaku-list')
    const listLabel = listSpan ? listSpan.closest('label') : null
    const label = document.createElement('label')
    const span = document.createElement('span')
    span.className = 'k-r2-ext-entry'
    span.textContent = 'R2 归档'
    span.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      openSettingsModal()
    })
    label.appendChild(span)
    if (listLabel && listLabel.parentNode) {
      listLabel.insertAdjacentElement('afterend', label)
    } else {
      form.appendChild(label)
    }
  }

  let observedForm = null
  let countObserver = null
  let loadedEpisode = null
  let legacyLoad = null

  function onSelectionChange(event) {
    if (!event.target.matches('#animes, #episodes')) return
    loadedEpisode = null
    legacyLoad = null
  }

  function bindFormObserver(form) {
    if (form === observedForm) return
    countObserver?.disconnect()
    observedForm?.removeEventListener('change', onSelectionChange, true)
    observedForm = form
    loadedEpisode = null
    legacyLoad = null
    if (!form) return

    injectEntryButton(form)
    form.addEventListener('change', onSelectionChange, true)

    const check = (records, initial = false) => {
      const selection = readSelection(form)
      if (!sameEpisode(loadedEpisode, selection)) loadedEpisode = null
      if (!sameEpisode(legacyLoad, selection)) legacyLoad = null

      const count = form.querySelector('[data-id="count"]')
      const tips = form.querySelector('#tips')
      const episodeId = count?.getAttribute('data-episode-id')
      const countChanged = records.some(({ target }) => count?.contains(target))
      const total = Number(count?.textContent?.match(/\(\d+\/(\d+)\)/)?.[1])

      // 原版的计数也会在调整过滤或密度时刷新。切集后要等新的加载提示。
      if (
        episodeId === null &&
        records.some(({ target }) => tips?.contains(target)) &&
        /^已加载 \d+ 条弹幕$/.test(tips.textContent)
      ) {
        legacyLoad = selection
      }

      if (
        !selection ||
        !(total > 0) ||
        (episodeId !== null && episodeId !== selection.episodeId)
      ) {
        loadedEpisode = null
        return
      }
      if (!initial && !countChanged) return
      if (episodeId === null && !initial && !legacyLoad) return

      loadedEpisode ||= selection
      handleEpisodeLoaded(loadedEpisode)
    }

    countObserver = new MutationObserver((records) => check(records))
    countObserver.observe(form, {
      childList: true,
      characterData: true,
      subtree: true,
      attributeFilter: ['data-episode-id'],
    })
    check([], true)
  }

  if (typeof GM_registerMenuCommand !== 'undefined') {
    GM_registerMenuCommand('弹幕 R2 归档设置', openSettingsModal)
  }

  const rootObserver = new MutationObserver(() => {
    const form = document.getElementById('k-player-danmaku-search-form')
    bindFormObserver(form)
  })
  rootObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  })

  const existingForm = document.getElementById('k-player-danmaku-search-form')
  if (existingForm) bindFormObserver(existingForm)
})()
