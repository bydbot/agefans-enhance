import { KPlayer } from '../..'
import { modal } from '../../../utils/modal'
import {
  clearLocalEpisodeCache,
  formatLocalTime,
  getArchiveSettings,
  getLocalCacheStats,
  saveArchiveSettings,
  testR2Connection,
  uploadEpisodeToR2,
} from './archive'

export function createArchiveModal(player: KPlayer) {
  const $open = $('#k-player-danmaku-search-form .open-danmaku-archive')

  $open.on('click', () => {
    const settings = getArchiveSettings()
    const hasCurrent = Boolean(player.danmaku?.state.currentEnvelope)

    const $root = $(`
      <div class="k-player-danmaku-archive-body">
        <section class="archive-section">
          <div class="archive-section-title">本地兜底（IndexedDB）</div>
          <label class="archive-check">
            <input type="checkbox" name="localCacheEnabled" />
            <span>启用本地兜底（上游失败时自动回退）</span>
          </label>
          <div class="archive-meta">
            <span data-id="cache-stats">统计中...</span>
            <button type="button" class="archive-btn archive-btn-ghost" data-id="clear-cache">清空缓存</button>
          </div>
        </section>

        <section class="archive-section">
          <div class="archive-section-title">R2 私人归档（仅上传）</div>
          <label class="archive-check">
            <input type="checkbox" name="r2Enabled" />
            <span>启用 R2 自动归档上传（后台静默执行）</span>
          </label>
          <label class="archive-field">
            <span>归档 Worker 地址</span>
            <input type="url" class="k-input" name="r2Url" placeholder="https://danmaku.225421520.xyz" autocomplete="off" />
          </label>
          <label class="archive-field">
            <span>鉴权 Token</span>
            <div class="archive-token-row">
              <input type="password" class="k-input" name="r2Token" placeholder="Bearer Token" autocomplete="off" />
              <button type="button" class="archive-btn archive-btn-ghost" data-id="toggle-token">显示</button>
            </div>
          </label>
          <div class="archive-inline-row">
            <label class="archive-check">
              <input type="checkbox" name="r2Gzip" />
              <span>启用 gzip 压缩</span>
            </label>
            <label class="archive-cooldown">
              <span>冷却(小时)</span>
              <input type="number" class="k-input" name="r2CooldownHours" min="0" max="720" step="1" />
            </label>
          </div>
          <div class="archive-hint">
            按集覆盖写入 R2，含拉取时间元数据；设置仅存油猴存储（不写入网页 localStorage）。
          </div>
        </section>

        <div class="archive-status" data-id="status"></div>

        <div class="archive-actions">
          <button type="button" class="archive-btn" data-id="test-conn">测试连接</button>
          <button type="button" class="archive-btn" data-id="upload-now" ${hasCurrent ? '' : 'disabled'}>归档当前集</button>
          <button type="button" class="archive-btn archive-btn-primary" data-id="save-settings">保存设置</button>
        </div>
      </div>
    `)

    const $localEnabled = $root.find<HTMLInputElement>('[name="localCacheEnabled"]')
    const $r2Enabled = $root.find<HTMLInputElement>('[name="r2Enabled"]')
    const $r2Url = $root.find<HTMLInputElement>('[name="r2Url"]')
    const $r2Token = $root.find<HTMLInputElement>('[name="r2Token"]')
    const $r2Gzip = $root.find<HTMLInputElement>('[name="r2Gzip"]')
    const $r2Cooldown = $root.find<HTMLInputElement>('[name="r2CooldownHours"]')
    const $status = $root.find('[data-id="status"]')
    const $stats = $root.find('[data-id="cache-stats"]')
    const $toggleToken = $root.find('[data-id="toggle-token"]')
    const $saveBtn = $root.find<HTMLButtonElement>('[data-id="save-settings"]')

    $localEnabled.prop('checked', settings.localCacheEnabled)
    $r2Enabled.prop('checked', settings.r2Enabled)
    $r2Url.val(settings.r2Url)
    $r2Token.val(settings.r2Token)
    $r2Gzip.prop('checked', settings.r2Gzip)
    $r2Cooldown.val(String(settings.r2CooldownHours))

    const makeCredKey = (url: string, token: string) =>
      `${url.trim().replace(/\/+$/, '')}\n${token.trim()}`

    // 仅记录已通过「测试连接」验证的那组地址与 Token（已启用且已保存的沿用，改任一字符即失效）
    let verifiedCredKey =
      settings.r2Enabled && settings.r2Url && settings.r2Token
        ? makeCredKey(settings.r2Url, settings.r2Token)
        : ''

    const setStatus = (text: string, type: 'info' | 'ok' | 'err' = 'info') => {
      $status.text(text).attr('data-type', type)
    }

    const readForm = () => ({
      localCacheEnabled: Boolean($localEnabled.prop('checked')),
      r2Enabled: Boolean($r2Enabled.prop('checked')),
      r2Url: String($r2Url.val() || '').trim(),
      r2Token: String($r2Token.val() || '').trim(),
      r2Gzip: Boolean($r2Gzip.prop('checked')),
      r2CooldownHours: Math.max(0, Number($r2Cooldown.val() || 0)),
    })

    const isCurrentVerified = (form = readForm()) =>
      Boolean(
        form.r2Url &&
          form.r2Token &&
          makeCredKey(form.r2Url, form.r2Token) === verifiedCredKey
      )

    const updateSaveState = (showHint = false) => {
      const form = readForm()
      const blocked = form.r2Enabled && !isCurrentVerified(form)
      $saveBtn.prop('disabled', blocked)
      if (showHint) {
        if (blocked) {
          setStatus('请先通过「测试连接」验证当前地址和 Token 后再保存', 'info')
        } else {
          setStatus('', 'info')
        }
      }
    }

    updateSaveState(false)

    $r2Url.on('input', () => updateSaveState(true))
    $r2Token.on('input', () => updateSaveState(true))
    $r2Enabled.on('change', () => updateSaveState(true))

    const refreshStats = async () => {
      const stats = await getLocalCacheStats()
      const latest = stats.latestFetchedAt
        ? ` · 最近 ${formatLocalTime(stats.latestFetchedAt)}`
        : ''
      $stats.text(`已缓存 ${stats.count} 集${latest}`)
    }
    refreshStats()

    $toggleToken.on('click', () => {
      const isPwd = $r2Token.attr('type') === 'password'
      $r2Token.attr('type', isPwd ? 'text' : 'password')
      $toggleToken.text(isPwd ? '隐藏' : '显示')
    })

    $root.find('[data-id="clear-cache"]').on('click', async () => {
      const ok = await clearLocalEpisodeCache()
      await refreshStats()
      setStatus(ok ? '本地缓存已清空' : '清空失败（IndexedDB 不可用）', ok ? 'ok' : 'err')
    })

    $root.find('[data-id="test-conn"]').on('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement
      const snapshot = readForm()
      btn.disabled = true
      setStatus('正在测试连接...', 'info')
      const res = await testR2Connection(snapshot)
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

    $root.find('[data-id="upload-now"]').on('click', async (e) => {
      const envelope = player.danmaku?.state.currentEnvelope
      if (!envelope) {
        setStatus('当前未加载剧集弹幕', 'err')
        return
      }
      const btn = e.currentTarget as HTMLButtonElement
      btn.disabled = true
      setStatus('正在上传归档当前集...', 'info')
      const res = await uploadEpisodeToR2(envelope, {
        force: true,
        settings: readForm(),
      })
      btn.disabled = false
      setStatus(res.message, res.ok ? 'ok' : 'err')
    })

    $saveBtn.on('click', () => {
      const form = readForm()
      if (form.r2Enabled && !isCurrentVerified(form)) {
        updateSaveState(true)
        return
      }
      saveArchiveSettings(form)
      setStatus('设置已保存', 'ok')
    })

    modal({
      title: '缓存与归档',
      content: $root,
      className: 'k-player-danmaku-archive',
      width: 460,
    })
  })
}
