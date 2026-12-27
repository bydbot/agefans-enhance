import { clamp } from 'lodash-es'
import { parseTime } from '../../../utils/parseTime'
import { KPlayer } from '../../Kplayer'
import './index.scss'

declare module '../../Kplayer' {
  interface KPlayer {
    touch: TouchController
  }
}

type GestureMode =
  | 'pending'
  | 'seek'
  | 'volume'
  | 'brightness'
  | 'longpress'
  | 'pinch'

const LONG_PRESS_MS = 450
const DOUBLE_TAP_MS = 280
const MOVE_THRESHOLD = 10
const LOCK_REVEAL_MS = 2800
const DOUBLE_TAP_DISTANCE = 36
const TEMP_SPEED = 2
const BRIGHTNESS_MIN = 0.2
const GHOST_CLICK_MS = 600
const PINCH_MIN_START_DISTANCE = 40
const PINCH_EXIT_SCALE = 0.75
const PINCH_ENTER_SCALE = 1.3
const PINCH_EXIT_MIN_DELTA = 45
const PINCH_ENTER_MIN_DELTA = 45
const PINCH_HUD_MIN_DELTA = 12

const ICON_LOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`
const ICON_UNLOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1"/></svg>`
const ICON_VOLUME = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`
const ICON_MUTE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
const ICON_SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`
const ICON_SEEK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 19 22 12 13 5 13 19"/><polygon points="2 19 11 12 2 5 2 19"/></svg>`
const ICON_ENTER_FULLSCREEN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`
const ICON_EXIT_FULLSCREEN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`

export class TouchController {
  private layer: HTMLDivElement
  private brightnessEl: HTMLDivElement
  private lockBtn: HTMLButtonElement
  private hudEl: HTMLDivElement

  private isLocked = false
  private brightness = 1

  private mode: GestureMode | null = null
  private startX = 0
  private startY = 0
  private startVolume = 1
  private startBrightness = 1
  private startVideoTime = 0
  private pendingSeekTime: number | null = null
  private prevSpeed: number | null = null
  private pinchStartDistance = 0
  private pinchDirection: 'enter' | 'exit' | null = null
  private pinchReady = false

  private longPressTimer?: number
  private singleTapTimer?: number
  private lockRevealTimer?: number
  private hudHideTimer?: number

  private lastTapTime = 0
  private lastTapX = 0
  private lastTapY = 0
  private lastTouchEndTime = 0

  private destroyFns: (() => void)[] = []

  constructor(private player: KPlayer) {
    player.touch = this

    const container = player.$videoWrapper[0]

    this.layer = document.createElement('div')
    this.layer.className = 'k-touch-layer'

    this.brightnessEl = document.createElement('div')
    this.brightnessEl.className = 'k-touch-brightness'

    this.lockBtn = document.createElement('button')
    this.lockBtn.type = 'button'
    this.lockBtn.className = 'k-touch-lock-btn'
    this.lockBtn.setAttribute('aria-label', '锁定屏幕')
    this.lockBtn.innerHTML = ICON_UNLOCK

    this.hudEl = document.createElement('div')
    this.hudEl.className = 'k-touch-hud'

    container.append(this.layer, this.brightnessEl, this.lockBtn, this.hudEl)

    this.bindEvents()
  }

  private isExpanded() {
    return (
      this.player.plyr.fullscreen.active ||
      this.player.isWideScreen ||
      this.player.$videoWrapper.hasClass('k-player-fullscreen')
    )
  }

  private getTouchDistance(t1: Touch, t2: Touch) {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
  }

  private enterFullscreen() {
    try {
      this.player.plyr.fullscreen.enter()
    } catch (error) {}
  }

  private exitExpanded() {
    const isFullscreen =
      this.player.plyr.fullscreen.active ||
      this.player.$videoWrapper.hasClass('k-player-fullscreen')
    if (isFullscreen) {
      try {
        this.player.plyr.fullscreen.exit()
      } catch (error) {}
      return
    }
    if (this.player.isWideScreen) {
      this.player.toggleWidescreen(false)
    }
  }

  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions
  ) {
    target.addEventListener(type, handler as EventListener, options)
    this.destroyFns.push(() => {
      target.removeEventListener(type, handler as EventListener, options)
    })
  }

  private bindEvents() {
    this.listen(this.layer, 'touchstart', this.onTouchStart, { passive: true })
    this.listen(this.layer, 'touchmove', this.onTouchMove, { passive: false })
    this.listen(this.layer, 'touchend', this.onTouchEnd, { passive: false })
    this.listen(this.layer, 'touchcancel', this.onTouchCancel, {
      passive: true,
    })

    // 桌面浏览器非模拟触屏下仍可用点击显隐、双击播放/暂停
    this.listen(this.layer, 'click', this.onMouseClick)

    // 在捕获阶段拦截 Plyr 3.6.4 内置在 .plyr 容器上的双击全屏监听（避免双击变成 全屏+播放）
    const onContainerDblClick = (e: MouseEvent) => {
      const controls = this.player.plyr.elements.controls
      if (controls && controls.contains(e.target as Node)) return
      e.stopImmediatePropagation()
      e.preventDefault()
      if (e.target === this.layer) {
        this.onMouseDblClick(e)
      }
    }
    const container = this.player.$videoWrapper[0]
    container.addEventListener('dblclick', onContainerDblClick, {
      capture: true,
    })
    this.destroyFns.push(() => {
      container.removeEventListener('dblclick', onContainerDblClick, {
        capture: true,
      })
    })

    this.listen(this.lockBtn, 'click', this.onLockClick)
    this.listen(this.lockBtn, 'dblclick', (e) => {
      e.stopPropagation()
      e.preventDefault()
    })
    this.listen(this.lockBtn, 'touchend', (e) => {
      e.stopPropagation()
    })

    // 禁用长按默认菜单，避免长按倍速时弹出浏览器上下文菜单
    this.listen(this.layer, 'contextmenu', (e) => {
      e.preventDefault()
    })
  }

  private onLockClick = (e: MouseEvent) => {
    e.stopPropagation()
    this.toggleLock()
  }

  private toggleLock(next = !this.isLocked) {
    this.isLocked = next
    const container = this.player.$videoWrapper[0]
    container.classList.toggle('k-touch-locked', next)
    this.lockBtn.innerHTML = next ? ICON_LOCK : ICON_UNLOCK
    this.lockBtn.setAttribute('aria-label', next ? '解除锁定' : '锁定屏幕')

    this.cancelActiveGesture()
    clearTimeout(this.singleTapTimer)

    if (next) {
      this.player.hideControls()
      this.revealLockButton()
      this.player.message.info('屏幕已锁定', 1200)
    } else {
      clearTimeout(this.lockRevealTimer)
      container.classList.remove('k-touch-lock-reveal')
      this.player.showControls(true)
      this.player.message.info('屏幕已解锁', 1200)
    }
  }

  private revealLockButton() {
    const container = this.player.$videoWrapper[0]
    container.classList.add('k-touch-lock-reveal')
    clearTimeout(this.lockRevealTimer)
    this.lockRevealTimer = window.setTimeout(() => {
      container.classList.remove('k-touch-lock-reveal')
    }, LOCK_REVEAL_MS)
  }

  private hideLockButton() {
    clearTimeout(this.lockRevealTimer)
    this.player.$videoWrapper[0].classList.remove('k-touch-lock-reveal')
  }

  private toggleLockButtonReveal() {
    const container = this.player.$videoWrapper[0]
    if (container.classList.contains('k-touch-lock-reveal')) {
      this.hideLockButton()
    } else {
      this.revealLockButton()
    }
  }

  private onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      this.cancelActiveGesture()
      clearTimeout(this.singleTapTimer)
      if (!this.isLocked) {
        this.mode = 'pinch'
        this.pinchDirection = this.isExpanded() ? 'exit' : 'enter'
        this.pinchStartDistance = this.getTouchDistance(
          e.touches[0],
          e.touches[1]
        )
        this.pinchReady = false
      }
      return
    }

    if (e.touches.length !== 1) {
      this.cancelActiveGesture()
      return
    }

    const touch = e.touches[0]
    this.startX = touch.clientX
    this.startY = touch.clientY
    this.pendingSeekTime = null

    if (this.isLocked) {
      this.mode = 'pending'
      return
    }

    this.mode = 'pending'
    this.startVolume = this.player.plyr.muted ? 0 : this.player.plyr.volume
    this.startBrightness = this.brightness
    this.startVideoTime = this.player.currentTime || 0

    clearTimeout(this.longPressTimer)
    this.longPressTimer = window.setTimeout(() => {
      if (this.mode !== 'pending') return
      this.mode = 'longpress'
      this.prevSpeed = this.player.plyr.speed
      this.player.plyr.speed = TEMP_SPEED
      this.showTopSpeedHud()
    }, LONG_PRESS_MS)
  }

  private onTouchMove = (e: TouchEvent) => {
    if (!this.mode) return

    if (this.mode === 'pinch') {
      if (e.touches.length !== 2) return
      const direction = this.pinchDirection
      if (!direction || this.isLocked) {
        this.cancelActiveGesture()
        return
      }
      if (direction === 'exit' ? !this.isExpanded() : this.isExpanded()) {
        this.cancelActiveGesture()
        return
      }
      e.preventDefault()

      const dist = this.getTouchDistance(e.touches[0], e.touches[1])
      if (this.pinchStartDistance < PINCH_MIN_START_DISTANCE) {
        this.pinchStartDistance = dist
        return
      }

      const isExit = direction === 'exit'
      const targetDist = isExit
        ? Math.min(
            this.pinchStartDistance * PINCH_EXIT_SCALE,
            this.pinchStartDistance - PINCH_EXIT_MIN_DELTA
          )
        : Math.max(
            this.pinchStartDistance * PINCH_ENTER_SCALE,
            this.pinchStartDistance + PINCH_ENTER_MIN_DELTA
          )
      const delta = isExit
        ? this.pinchStartDistance - dist
        : dist - this.pinchStartDistance
      const requiredDelta = Math.max(
        1,
        isExit
          ? this.pinchStartDistance - targetDist
          : targetDist - this.pinchStartDistance
      )
      const ready = delta >= requiredDelta
      this.pinchReady = ready

      const icon = isExit ? ICON_EXIT_FULLSCREEN : ICON_ENTER_FULLSCREEN
      if (ready) {
        this.showMeterHud(icon, isExit ? '松开退出全屏' : '松开进入全屏', 100)
      } else if (delta >= PINCH_HUD_MIN_DELTA) {
        const pct = Math.round(clamp((delta / requiredDelta) * 100, 0, 100))
        this.showMeterHud(
          icon,
          isExit ? '继续捏合退出全屏' : '继续张开进入全屏',
          pct
        )
      } else {
        this.hideHud()
      }
      return
    }

    if (e.touches.length !== 1) return

    if (this.isLocked) {
      if (this.isExpanded()) e.preventDefault()
      return
    }

    const touch = e.touches[0]
    const dx = touch.clientX - this.startX
    const dy = touch.clientY - this.startY
    const rect = this.layer.getBoundingClientRect()
    if (!rect.width || !rect.height) return

    if (this.mode === 'longpress') {
      e.preventDefault()
      return
    }

    if (this.mode === 'pending') {
      if (Math.hypot(dx, dy) < MOVE_THRESHOLD) return

      clearTimeout(this.longPressTimer)

      if (Math.abs(dx) >= Math.abs(dy)) {
        this.mode = 'seek'
      } else if (this.isExpanded()) {
        const localX = this.startX - rect.left
        this.mode = localX < rect.width / 2 ? 'brightness' : 'volume'
      } else {
        // 非全屏模式下将竖滑让给页面滚动
        this.mode = null
        return
      }
    }

    if (this.mode === 'seek') {
      e.preventDefault()
      const duration = this.player.plyr.duration
      if (!duration || !isFinite(duration)) return

      const scrubSpan = clamp(duration * 0.25, 60, 180)
      const deltaSec = (dx / rect.width) * scrubSpan
      const safeMax = Math.max(0, duration - 0.1)
      const target = clamp(this.startVideoTime + deltaSec, 0, safeMax)
      this.pendingSeekTime = target

      const actualDelta = Math.round(target - this.startVideoTime)
      const sign = actualDelta >= 0 ? '+' : '-'
      this.showSeekHud(
        `${parseTime(target)} / ${parseTime(duration)}`,
        `${sign}${parseTime(Math.abs(actualDelta))}`
      )
      return
    }

    if (this.mode === 'volume') {
      e.preventDefault()
      const next = clamp(this.startVolume - dy / (rect.height * 0.7), 0, 1)
      if (next > 0 && this.player.plyr.muted) {
        this.player.plyr.muted = false
      }
      this.player.plyr.volume = next
      const pct = Math.round(next * 100)
      this.showMeterHud(pct === 0 ? ICON_MUTE : ICON_VOLUME, `${pct}%`, pct)
      return
    }

    if (this.mode === 'brightness') {
      e.preventDefault()
      const next = clamp(
        this.startBrightness - dy / (rect.height * 0.7),
        BRIGHTNESS_MIN,
        1
      )
      this.brightness = next
      this.brightnessEl.style.opacity = (1 - next).toFixed(3)
      const pct = Math.round(
        ((next - BRIGHTNESS_MIN) / (1 - BRIGHTNESS_MIN)) * 100
      )
      this.showMeterHud(ICON_SUN, `亮度 ${pct}%`, pct)
    }
  }

  private onTouchEnd = (e: TouchEvent) => {
    this.lastTouchEndTime = Date.now()
    clearTimeout(this.longPressTimer)

    const currentMode = this.mode
    this.mode = null

    if (!currentMode) return

    if (currentMode === 'pinch') {
      const direction = this.pinchDirection
      const shouldAct =
        this.pinchReady &&
        !this.isLocked &&
        direction != null &&
        (direction === 'exit' ? this.isExpanded() : !this.isExpanded())
      this.pinchStartDistance = 0
      this.pinchDirection = null
      this.pinchReady = false
      this.hideHud()
      if (shouldAct) {
        if (direction === 'exit') {
          this.exitExpanded()
        } else {
          this.enterFullscreen()
        }
      }
      return
    }

    if (currentMode === 'longpress') {
      this.restoreTempSpeed()
      this.hideHud()
      return
    }

    if (currentMode === 'seek') {
      if (this.pendingSeekTime != null) {
        this.player.currentTime = this.pendingSeekTime
        this.pendingSeekTime = null
      }
      this.hideHud(300)
      return
    }

    if (currentMode === 'volume' || currentMode === 'brightness') {
      this.hideHud(450)
      return
    }

    // 认为是点按
    const touch = e.changedTouches[0]
    const dx = touch ? touch.clientX - this.startX : 0
    const dy = touch ? touch.clientY - this.startY : 0
    if (Math.hypot(dx, dy) >= MOVE_THRESHOLD) return

    if (this.isLocked) {
      this.toggleLockButtonReveal()
      return
    }

    const now = Date.now()
    const isDoubleTap =
      now - this.lastTapTime <= DOUBLE_TAP_MS &&
      Math.hypot(
        (touch?.clientX ?? this.startX) - this.lastTapX,
        (touch?.clientY ?? this.startY) - this.lastTapY
      ) <= DOUBLE_TAP_DISTANCE

    if (isDoubleTap) {
      if (e.cancelable) e.preventDefault()
      clearTimeout(this.singleTapTimer)
      this.lastTapTime = 0
      this.player.plyr.togglePlay()
      this.player.showControls(true)
    } else {
      this.lastTapTime = now
      this.lastTapX = touch?.clientX ?? this.startX
      this.lastTapY = touch?.clientY ?? this.startY
      clearTimeout(this.singleTapTimer)
      this.singleTapTimer = window.setTimeout(() => {
        this.player.toggleControls()
      }, DOUBLE_TAP_MS)
    }
  }

  private onTouchCancel = () => {
    this.cancelActiveGesture()
  }

  private cancelActiveGesture() {
    clearTimeout(this.longPressTimer)
    this.pendingSeekTime = null
    this.pinchStartDistance = 0
    this.pinchDirection = null
    this.pinchReady = false
    if (this.mode === 'longpress') {
      this.restoreTempSpeed()
    }
    this.mode = null
    this.hideHud()
  }

  private restoreTempSpeed() {
    if (this.prevSpeed != null) {
      this.player.plyr.speed = this.prevSpeed
      this.prevSpeed = null
    }
  }

  private onMouseClick = () => {
    if (Date.now() - this.lastTouchEndTime < GHOST_CLICK_MS) return
    if (this.isLocked) {
      this.toggleLockButtonReveal()
      return
    }
    clearTimeout(this.singleTapTimer)
    this.singleTapTimer = window.setTimeout(() => {
      this.player.toggleControls()
    }, DOUBLE_TAP_MS)
  }

  private onMouseDblClick = (e: MouseEvent) => {
    if (Date.now() - this.lastTouchEndTime < GHOST_CLICK_MS) return
    if (this.isLocked) return
    clearTimeout(this.singleTapTimer)
    this.player.plyr.togglePlay()
    this.player.showControls(true)
  }

  private showTopSpeedHud() {
    clearTimeout(this.hudHideTimer)
    this.hudEl.className = 'k-touch-hud is-top is-visible'
    this.hudEl.innerHTML = `<span class="k-touch-speed-dot"></span><span>${TEMP_SPEED}x 倍速播放中</span>`
  }

  private showSeekHud(mainText: string, deltaText: string) {
    clearTimeout(this.hudHideTimer)
    this.hudEl.className = 'k-touch-hud is-visible'
    this.hudEl.innerHTML = `<div class="k-touch-hud-icon">${ICON_SEEK}</div><div class="k-touch-hud-text">${mainText}</div><div class="k-touch-hud-sub">${deltaText}</div>`
  }

  private showMeterHud(icon: string, label: string, percent: number) {
    clearTimeout(this.hudHideTimer)
    this.hudEl.className = 'k-touch-hud is-visible'
    this.hudEl.innerHTML = `<div class="k-touch-hud-icon">${icon}</div><div class="k-touch-hud-bar"><div class="k-touch-hud-bar-fill" style="width:${percent}%"></div></div><div class="k-touch-hud-sub">${label}</div>`
  }

  private hideHud(delay = 0) {
    clearTimeout(this.hudHideTimer)
    if (delay <= 0) {
      this.hudEl.classList.remove('is-visible')
      return
    }
    this.hudHideTimer = window.setTimeout(() => {
      this.hudEl.classList.remove('is-visible')
    }, delay)
  }

  destroy() {
    this.cancelActiveGesture()
    clearTimeout(this.singleTapTimer)
    clearTimeout(this.lockRevealTimer)
    clearTimeout(this.hudHideTimer)

    this.destroyFns.forEach((fn) => fn())
    this.destroyFns = []

    this.layer.remove()
    this.brightnessEl.remove()
    this.lockBtn.remove()
    this.hudEl.remove()
  }
}

export function setup(player: KPlayer) {
  new TouchController(player)
}
