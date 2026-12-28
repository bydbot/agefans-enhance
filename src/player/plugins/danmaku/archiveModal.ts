import { modal } from '../../../utils/modal'
import {
  clearLocalEpisodeCache,
  formatLocalTime,
  getLocalCacheStats,
  isLocalCacheEnabled,
  setLocalCacheEnabled,
} from './archive'

export function createCacheModal() {
  $('#k-player-danmaku-search-form .open-danmaku-cache').on('click', () => {
    const $root = $(`
      <div class="k-player-danmaku-cache-body">
        <section class="cache-section">
          <div class="cache-section-title">本地兜底（IndexedDB）</div>
          <label class="cache-check">
            <input type="checkbox" name="localCacheEnabled" />
            <span>启用本地兜底（上游失败时自动回退）</span>
          </label>
          <div class="cache-meta">
            <span data-id="cache-stats">统计中...</span>
            <button type="button" class="cache-btn cache-btn-ghost" data-id="clear-cache">清空缓存</button>
          </div>
        </section>
        <div class="cache-status" data-id="status" role="status"></div>
        <div class="cache-actions">
          <button type="button" class="cache-btn cache-btn-primary" data-id="save-settings">保存设置</button>
        </div>
      </div>
    `)

    const $localEnabled = $root.find('[name="localCacheEnabled"]')
    const $status = $root.find('[data-id="status"]')
    const $stats = $root.find('[data-id="cache-stats"]')

    $localEnabled.prop('checked', isLocalCacheEnabled())

    const setStatus = (text: string, type: 'ok' | 'err') => {
      $status.text(text).attr('data-type', type)
    }

    const refreshStats = async () => {
      const stats = await getLocalCacheStats()
      const latest = stats.latestFetchedAt
        ? ` · 最近 ${formatLocalTime(stats.latestFetchedAt)}`
        : ''
      $stats.text(`已缓存 ${stats.count} 集${latest}`)
    }
    refreshStats()

    $root.find('[data-id="clear-cache"]').on('click', async () => {
      const ok = await clearLocalEpisodeCache()
      await refreshStats()
      setStatus(
        ok ? '本地缓存已清空' : '清空失败（IndexedDB 不可用）',
        ok ? 'ok' : 'err'
      )
    })

    $root.find('[data-id="save-settings"]').on('click', () => {
      try {
        setLocalCacheEnabled(Boolean($localEnabled.prop('checked')))
        setStatus('设置已保存', 'ok')
      } catch {
        setStatus('保存失败（油猴存储不可用）', 'err')
      }
    })

    modal({
      title: '本地弹幕缓存',
      content: $root,
      className: 'k-player-danmaku-cache',
      width: 460,
    })
  })
}
