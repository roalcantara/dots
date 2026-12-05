// Generates the fn layer: the "dots" profile's rules in karabiner.json and config/dots/hotkeys.json (read by
// the kb Raycast extension's Hotkeys command). Run `mise run karabiner:build`; `--check` exits 1 when either
// committed file differs from src/bindings.ts. DOTS_KARABINER_DIR and DOTS_HOTKEYS_JSON redirect outputs (tests).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { complexModifications, ifApp, map, rule, writeToProfile } from 'karabiner.ts'
import { type Binding, bindings, type Group } from './bindings'

const PROFILE = 'dots'
const dir = process.env.DOTS_KARABINER_DIR ?? join(import.meta.dir, '..')
const karabinerJson = join(dir, 'karabiner.json')
const hotkeysJson = process.env.DOTS_HOTKEYS_JSON ?? join(import.meta.dir, '../../dots/hotkeys.json')
const GROUPS: readonly Group[] = ['Spaces', 'Windows', 'Layout', 'Apps', 'System']

const quote = (arg: string) => (/^[\w.+-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`)

const KEYS: Readonly<Record<string, string>> = {
  left_arrow: '←',
  right_arrow: '→',
  up_arrow: '↑',
  down_arrow: '↓',
  return_or_enter: 'Return',
  escape: 'Esc',
  tab: 'Tab',
  grave_accent_and_tilde: '`',
  open_bracket: '[',
  close_bracket: ']',
  backslash: '\\',
  hyphen: '−',
  equal_sign: '=',
}
const SYMBOLS: Readonly<Record<string, string>> = { control: '⌃', option: '⌥', shift: '⇧' }
const ORDER = ['control', 'option', 'shift']

// "fn ⇧ 1": the key as hotkeys.json and yb's trace (YB_KEY) name it.
const keysOf = (x: Binding): string =>
  ['fn', ...ORDER.filter(m => x.mods.includes(m as never)).map(m => SYMBOLS[m]), KEYS[x.key] ?? x.key.toUpperCase()].join(' ')

const manipulator = (binding: Binding) => ({
  type: 'basic' as const,
  description: binding.label,
  // Caps Lock counts as a modifier to Karabiner; optional keeps every key working while it is on.
  from: { key_code: binding.key, modifiers: { mandatory: ['fn', ...binding.mods], optional: ['caps_lock'] } },
  to: binding.sends
    ? [{ key_code: binding.sends }]
    : [{ shell_command: `PATH=/opt/homebrew/bin:/usr/bin:/bin YB_KEY='${keysOf(binding)}' "$HOME/.local/bin/yb" ${(binding.yb ?? []).map(quote).join(' ')}` }],
})

// Option held alone for a second, in a terminal, sends F19 (with Option still down, so zsh reads Alt+F19), which
// config/zsh/opt/keybindings/keys-hint.zsh binds to its key hint: a terminal tells the shell nothing about Option
// on its own. Option keeps working as Option; only Caps Lock may also be on, as in the fn layer.
const TERMINALS = ['^com\\.mitchellh\\.ghostty$', '^com\\.superlogical\\.rex$', '^com\\.microsoft\\.VSCode$']
const optionHoldRule = () =>
  rule('Option held: shell key hint', ifApp(TERMINALS)).manipulators(
    (['left_option', 'right_option'] as const).map(key =>
      map(key, null, 'caps_lock')
        .to(key)
        // Karabiner lets go of `to` when these fire, and a second press of the same key is undone with it: the other
        // Option goes down first, so Option stays held (F19 arrives as Option+F19) until it is released, which the
        // shell watches for. Both Options are Alt in the three terminals.
        .toIfHeldDown(key === 'left_option' ? 'right_option' : 'left_option')
        .toIfHeldDown('f19', undefined, { repeat: false }) // once per hold: a repeat would re-show the hint
        .parameters({ 'basic.to_if_held_down_threshold_milliseconds': 1000 })
    )
  )

const rules = () => [
  ...GROUPS.map(group =>
    rule(`fn layer: ${group}`).manipulators(bindings.filter(x => x.group === group).map(manipulator) as never)
  ),
  optionHoldRule(),
]

const hotkeys = () =>
  bindings.map(x => ({
    keys: keysOf(x),
    label: x.label,
    group: x.group,
    description: x.description,
    ...(x.picture ? { picture: x.picture } : {}),
    run: x.sends ? { sends: x.sends } : { yb: [...(x.yb ?? [])] },
  }))

const hotkeysText = () => `${JSON.stringify(hotkeys(), null, 2)}\n`

function check(): number {
  const expected = JSON.parse(JSON.stringify(complexModifications(rules()).rules))
  const committed = JSON.parse(readFileSync(karabinerJson, 'utf8'))
  const profile = committed.profiles?.find((p: { name: string }) => p.name === PROFILE)
  const problems = [
    Bun.deepEquals(profile?.complex_modifications?.rules, expected) ? '' : `${karabinerJson}: the ${PROFILE} rules`,
    readFileSync(hotkeysJson, 'utf8') === hotkeysText() ? '' : hotkeysJson,
  ].filter(Boolean)
  for (const problem of problems) console.error(`stale: ${problem} (run mise run karabiner:build)`)
  return problems.length === 0 ? 0 : 1
}

if (process.argv.includes('--check')) process.exit(check())
writeToProfile({ name: PROFILE, karabinerJsonPath: karabinerJson }, rules())
writeFileSync(hotkeysJson, hotkeysText())
