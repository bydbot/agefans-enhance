import './popover.scss'

let activePopoverCloser: (() => void) | undefined

export function popover(opts: {
  target: string | JQuery
  overlay: string | JQuery
  trigger?: 'hover' | 'click'
  /**
   * Extra class on `.k-popover-content`. Use `k-popover-content--menu` for
   * menu-style overlays: it insets the content so the menu's own corners nest
   * concentrically inside the panel's, and makes the menu (not the panel)
   * scroll so the inset survives scrolling.
   */
  className?: string
  /** Clicking a `.k-menu-item` inside the panel closes the popover. */
  closeOnMenuClick?: boolean
  onVisibleChange?: (visible: boolean) => void
}) {
  const {
    target,
    overlay,
    trigger = 'click',
    className,
    closeOnMenuClick = false,
    onVisibleChange,
  } = opts
  const $target = $(target as JQuery)
  const $content = $(
    `<div class="k-popover-overlay"><div class="k-popover-content"></div></div>`
  )
  $content.on('click', (e) => e.stopPropagation())
  const $panel = $content.find('.k-popover-content')
  if (className) $panel.addClass(className)
  $panel.append(overlay)
  $target.addClass('k-popover')
  $target.append($content)

  let isActive = false
  let timeId: number | undefined

  const applyVisible = (visible: boolean) => {
    if (visible) {
      if (activePopoverCloser && activePopoverCloser !== closeSelf) {
        activePopoverCloser()
      }
      activePopoverCloser = closeSelf
      isActive = true
      $content.stop(true, true).fadeIn('fast')
      $target.addClass('k-popover-active')
      onVisibleChange?.(true)
    } else {
      if (activePopoverCloser === closeSelf) {
        activePopoverCloser = undefined
      }
      isActive = false
      $content.stop(true, true).fadeOut('fast')
      $target.removeClass('k-popover-active')
      onVisibleChange?.(false)
    }
  }

  const closeSelf = () => {
    clearTimeout(timeId)
    if (isActive) applyVisible(false)
  }

  const toggle = (visible: boolean, delay?: number) => {
    clearTimeout(timeId)
    if (delay == null) {
      applyVisible(visible)
      return
    }
    timeId = window.setTimeout(() => {
      applyVisible(visible)
    }, delay)
  }

  if (closeOnMenuClick) {
    $panel.on('click', '.k-menu-item', () => {
      toggle(false)
    })
  }

  if (trigger === 'click') {
    $target.on('click', () => {
      toggle(!isActive)
    })
    window.addEventListener(
      'click',
      (e) => {
        if (!$target[0].contains(e.target as any)) {
          if (isActive) toggle(false)
        }
      },
      { capture: true }
    )
  } else {
    $target.on('mouseenter', () => {
      toggle(true, 100)
    })
    $target.on('mouseleave', () => {
      toggle(false, 100)
    })
  }

  return $target
}
