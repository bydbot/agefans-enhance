import { KPlayer } from '../../Kplayer'
import { KeyBindings } from './keybindings'
import { Command, Commands } from './types'
import { normalizeKeyEvent } from './utils'

declare module '../../KPlayer' {
  interface KPlayer {
    shortcuts: Shortcuts
  }
}

export class Shortcuts {
  constructor(private player: KPlayer) {
    player.shortcuts = this
    // 触屏版默认不挂载键盘监听，仅保留命令注册表供其他插件与适配器调用
  }
  static Commands = Commands
  static keyBindings = new KeyBindings()
  private static commands: Command[] = []

  static registerCommand(
    command: Command['command'],
    keydown: Command['keydown'],
    keyup?: Command['keyup']
  ) {
    this.commands.push({ command, keydown, keyup })
  }

  handleKeyEvent = (e: KeyboardEvent) => {
    if (/input|textarea|select/i.test(document.activeElement?.tagName!)) return
    const key = normalizeKeyEvent(e)

    const command = Shortcuts.keyBindings.getCommand(key)
    if (command) {
      e.preventDefault()
      this.invoke(command, e)
    }
  }

  invoke(command: string, e: KeyboardEvent) {
    const cmd = Shortcuts.commands.find((cmd) => cmd.command === command)
    if (cmd) {
      const type = e.type === 'keydown' ? 'keydown' : 'keyup'
      cmd[type]?.call(this.player, e)
    }
  }

  destroy() {}
}

customElements.define(
  'k-shortcuts-tip',
  class extends HTMLElement {
    constructor() {
      super()
      this.attachShadow({ mode: 'open' })
    }
  }
)

export function setup(player: KPlayer) {
  new Shortcuts(player)
}
