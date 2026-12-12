-- Custom actions: each shows up in the command palette, can be bound to a key, and runs from the CLI with `rex do <name>`.
-- Run `rex config reload` after changing this file. The table's shape is documented at the top of util.lua.
-- https://superlogical.com/rex/docs/customize/actions
-- https://superlogical.com/rex/docs/customize/custom-ui

local util = require("util")
-- each step (context, answer, cwd and where it came from, command, result) to ~/.local/state/rex/actions.log
util.debug = true

util.setup({
  -- a blank shell in a new window (overrides the app's own New Window, shift+cmd+n)
  ["shift+cmd+n"] = {
    title = "Open Scratch Window",
    name = "scratch",
    cwd = "~",
    focus = true
  },

  -- pick: a folder of ~/Work, opened in a new window there
  ["alt+cmd+p"] = {
    title = "Open Project",
    pick = {
      placeholder = "Filter projects",
      items = "find ~/Work -mindepth 1 -maxdepth 1 -type d -not -name '.*' | sort",
      item = function(dir)
        return { id = dir, title = dir:match("[^/]+$"), subtitle = util.tilde(dir), icon = "folder" }
      end,
    },
    cwd = "{}",
    label = "{}",
  },

  -- input: a branch name, typed as a command at the focused prompt
  ["alt+cmd+b"] = {
    title = "Git: New Branch…",
    name = "new_branch",
    input = { title = "New branch", placeholder = "feature/…", value = "feature/", confirm = "Create branch" },
    run = "git switch -c {}",
    open = "prompt",
  },

  -- pick from a command's output: a tracked file of the focused pane's repo, edited in a split on the right
  ["alt+cmd+e"] = {
    title = "Edit File…",
    pick = {
      placeholder = "Filter files",
      items = function(ctx)
        local out = util.sh("git ls-files", { cwd = util.focused_cwd(ctx) })
        local files = {}
        for f in out:gmatch("[^\n]+") do
          files[#files + 1] = { id = f, icon = "document" }
        end
        return files
      end
    },
    run = "nvim {}",
    open = "right",
    size = 0.6,
  },

  -- interactive pick in a float (7.5k pages, past rex.ui.pick's 2,000), the choice typed at the prompt
  ["alt+cmd+l"] = {
    title = "Insert tldr Command…",
    name = "tldr_insert",
    run = "tldr -l | fzf --prompt 'tldr> ' --preview 'tldr --color always {}' --preview-window right,65%",
    open = "float",
    into = "prompt",
  },

  -- input + command, output kept in a split below
  {
    title = "Look Up Command…",
    input = { title = "tldr", placeholder = "command" },
    run = "tldr {}",
    open = "down",
    keep = true,
    label = "tldr {}",
  },

  -- command in the background, its output copied to the clipboard
  ["alt+cmd+c"] = {
    title = "Git: Copy Branch Name",
    run = "git branch --show-current",
    open = "clipboard",
  },

  -- toggles a full-width panel at the bottom of the tab, following this file's debug log and the server's own log
  ["alt+cmd+g"] = {
    title = "Toggle Rex Logs",
    name = "rex_logs",
    run = [[tail -n 30 -F ~/.local/state/rex/actions.log "$HOME/Library/Application Support/rex/servers/"*.log]],
    open = "down",
    span = true,
    size = 0.1,
    toggle = true,
    label = "rex logs",
    focus = false,
  },

  -- toggles the Superpowers tracker: a 48-column column beside the focused pane, following its repo's plan
  -- (docs/superpowers/specs/2026-12-05-rex-superpowers-tracker-design.md,
  --  docs/superpowers/specs/2026-12-05-sptrack-ui-design.md)
  ["alt+cmd+s"] = {
    title = "Toggle Superpowers Tracker",
    name = "superpowers_tracker",
    run = function(_, ctx)
      return "sptrack" .. (ctx.block_id and (" --block " .. util.quote(ctx.block_id)) or "")
    end,
    open = "right",
    size = function(ctx)
      local s = ctx.block_id and rex.block.call(util.terminal, "size", { block_id = ctx.block_id })
      local cols = s and s.columns or 120
      -- 48 columns: the minimum card (MIN_W in config/bin/src/sptrack/layout.ts) plus margins needs about 44
      return math.max(0.25, math.min(0.5, 48 / cols))
    end,
    toggle = true,
    label = "superpowers",
    focus = false,
  },

  -- list entries have no shortcut (or set `key = "..."`): palette and `rex do htop` only
  {
    title = "htop",
    run = "htop",
    open = "float",
  },

  -- an existing action on a new key, freeing its old one
  ["cmd+\\"] = { action = "client.sidebar.toggle", unbind = "cmd+/" },
})

rex.action {
  name  = "kb_layout",
  title = "Open Kb Layout",
  run   = function()
    -- rex new kb -c ~/Work/kb
    -- rex split -s kb --split=below --ratio 30 --label watcher --focus=false -- npm test -- --watch
    -- rex split -s kb --split=right --focus=false
    local cwd = util.expand("~/Work/kb")
    local session, err = rex.call("session.create", {
      label = "kb",
      initial_windows = {
        {
          layout = rex.layout.vertical(
            0.7,
            rex.layout.horizontal(
              0.5,
              rex.layout.block {
                flavor = util.flavor,
                options = { cwd = cwd },
              },
              rex.layout.block {
                flavor = util.flavor,
                options = { cwd = cwd },
              }
            ),
            rex.layout.block {
              flavor = util.flavor,
              label = "watcher",
              options = {
                cwd = cwd,
                command = { "npm", "test", "--", "--watch" },
              },
            }
          ),
        },
      },
    })
    if err ~= nil then error(err, 0) end

    local block_ids = session.initial_windows[1].block_ids
    return {
      session_id = session.session_id,
      main_block_id = block_ids[1],
      right_block_id = block_ids[2],
      watcher_block_id = block_ids[3],
    }
  end,
}

rex.bind("alt+cmd+k", "kb_layout")

-- Rex Actions Reference for macOS
-- https://superlogical.com/rex/docs/reference/mac-actions
-- actions:
--   client.window.new:
--     name: New Window
--     shortcut: shift+cmd+n
--     tags: [window]
--   client.window.close:
--     name: Close Window
--     shortcut: shift+cmd+w
--     tags: [window]
--   client.window.fullscreen.toggle:
--     name: Toggle Full Screen
--     shortcut: ctrl+cmd+f
--     tags: [window]
--   client.close:
--     name: Close
--     desc: Closes the focused pane, else the selected tab, else the window.
--     shortcut: cmd+w
--     tags: [window]
--   client.palette.toggle:
--     name: Command Palette…
--     shortcut: shift+cmd+p
--     tags: [app]
--   client.settings:
--     name: Settings…
--     shortcut: cmd+,
--     tags: [app]
--   client.diagnostics:
--     name: Rex Diagnostics
--     shortcut: shift+cmd+,
--     tags: [app]
--   client.update.accept:
--     name: Install Update
--     desc: The menu shows the current update's own title; this is the static fallback.
--     shortcut: shift+cmd+u
--     tags: [app]
--   client.update.accept_when_idle:
--     name: Relaunch when Idle
--     desc: Relaunches into a downloaded update once Rex's windows are out of sight.
--     shortcut: alt+shift+cmd+u
--     tags: [app]
--   client.notice.dismiss:
--     name: Dismiss Notice
--     shortcut: shift+cmd+.
--     tags: [app]
--   session.new:
--     name: New Session
--     shortcut: cmd+n
--     tags: [session]
--   session.new.on_host:
--     name: New Session on Host…
--     shortcut: alt+cmd+n
--     tags: [session]
--   session.switch:
--     name: Change Session…
--     shortcut: cmd+k
--     tags: [session]
--   session.undo_close:
--     name: Undo Close
--     desc: Reopens the pane you closed most recently. Repeat to reopen the one before.
--     shortcut: shift+cmd+t
--     tags: [session]
--   session.refresh:
--     name: Refresh Sessions
--     shortcut: cmd+r
--     tags: [session]
--   client.tab.new:
--     name: New Tab
--     shortcut: cmd+t
--     tags: [tab]
--   client.tab.close:
--     name: Close Tab
--     shortcut: alt+cmd+w
--     tags: [tab]
--   client.tab.next:
--     name: Show Next Tab
--     shortcut:
--     - ctrl+tab
--     - shift+cmd+]
--     tags: [tab]
--   client.tab.previous:
--     name: Show Previous Tab
--     shortcut:
--     - ctrl+shift+tab
--     - shift+cmd+[
--     tags: [tab]
--   client.tab.goto:
--     name: Go to Tab
--     desc: "`index` is a required integer. The tab to show. Tabs count from 1, and -1 means the last tab."
--     shortcut:
--     - cmd+[Digit1]
--     - cmd+[Digit2]
--     - cmd+[Digit3]
--     - cmd+[Digit4]
--     - cmd+[Digit5]
--     - cmd+[Digit6]
--     - cmd+[Digit7]
--     - cmd+[Digit8]
--     - cmd+[Digit9]
--     tags: [tab]
--   client.tab.move.backward:
--     name: Move Tab Backward
--     shortcut: ctrl+shift+up
--     tags: [tab]
--   client.tab.move.forward:
--     name: Move Tab Forward
--     shortcut: ctrl+shift+down
--     tags: [tab]
--   client.tab.unread:
--     name: Mark as Unread
--     desc: "`block_id` is a string. The pane to mark. If omitted, a pane of the tab window_id names, or else the selected tab's focused pane. `unread` is a boolean. true marks the tab or pane as unread and false marks it read. Omit to toggle. `window_id` is a string. The identifier that the tab's server assigned to its window. If omitted, the tab that holds block_id, or else the selected tab."
--     shortcut: alt+cmd+u
--     tags: [tab]
--   pane.split.left:
--     name: Split Pane Left
--     shortcut: shift+cmd+left
--     tags: [pane]
--   pane.split.right:
--     name: Split Pane Right
--     shortcut:
--     - cmd+d
--     - shift+cmd+right
--     tags: [pane]
--   pane.split.up:
--     name: Split Pane Up
--     shortcut: shift+cmd+up
--     tags: [pane]
--   pane.split.down:
--     name: Split Pane Down
--     shortcut:
--     - shift+cmd+d
--     - shift+cmd+down
--     tags: [pane]
--   pane.split.auto:
--     name: Split Pane Best Fit
--     shortcut: cmd+enter
--     tags: [pane]
--   pane.focus.left:
--     name: Focus Pane Left
--     shortcut: alt+cmd+left
--     tags: [pane]
--   pane.focus.right:
--     name: Focus Pane Right
--     shortcut: alt+cmd+right
--     tags: [pane]
--   pane.focus.up:
--     name: Focus Pane Up
--     shortcut: alt+cmd+up
--     tags: [pane]
--   pane.focus.down:
--     name: Focus Pane Down
--     shortcut: alt+cmd+down
--     tags: [pane]
--   pane.focus_next:
--     name: Focus Next Pane
--     shortcut: cmd+]
--     tags: [pane]
--   pane.focus_previous:
--     name: Focus Previous Pane
--     shortcut: cmd+[
--     tags: [pane]
--   client.navigate.back:
--     name: Navigate Back
--     desc: Goes back to the pane you were in before this one, in any tab or session. Repeat to keep going back.
--     shortcut: alt+cmd+[
--     tags: [pane]
--   client.navigate.forward:
--     name: Navigate Forward
--     desc: Returns to the pane that Navigate Back left. Repeat to go forward again.
--     shortcut: alt+cmd+]
--     tags: [pane]
--   pane.move.left:
--     name: Move Pane Left
--     shortcut: alt+shift+cmd+left
--     tags: [pane]
--   pane.move.right:
--     name: Move Pane Right
--     shortcut: alt+shift+cmd+right
--     tags: [pane]
--   pane.move.up:
--     name: Move Pane Up
--     shortcut: alt+shift+cmd+up
--     tags: [pane]
--   pane.move.down:
--     name: Move Pane Down
--     shortcut: alt+shift+cmd+down
--     tags: [pane]
--   pane.float:
--     name: Float Pane
--     shortcut: alt+cmd+enter
--     tags: [pane]
--   pane.minimize_floating:
--     name: Minimize Floating Window
--     shortcut: alt+cmd+m
--     tags: [pane]
--   pane.minimize_all_floating:
--     name: Minimize All Floating Windows
--     shortcut: alt+shift+cmd+enter
--     tags: [pane]
--   pane.zoom:
--     name: Zoom Pane
--     shortcut: shift+cmd+enter
--     tags: [pane]
--   pane.close:
--     name: Close Pane
--     shortcut: cmd+w
--     tags: [pane]
--   pane.go_to_directory:
--     name: Go to Directory…
--     shortcut: shift+cmd+g
--     tags: [pane]
--   pane.go_to:
--     name: Go to Anything…
--     shortcut: cmd+p
--     tags: [pane]
--   pane.insert_path:
--     name: Insert Path…
--     shortcut: ctrl+cmd+i
--     tags: [pane]
--   pane.copy_mode.enter:
--     name: Enter Copy Mode
--     desc: Moves through the focused terminal's scrollback and selects text with the keyboard.
--     shortcut: shift+cmd+c
--     tags: [pane]
--   pane.copy_mode.exit:
--     name: Exit Copy Mode
--     desc: Leaves copy mode and scrolls the terminal back to where it was.
--     shortcut:
--     - esc
--     - q
--     tags: [pane]
--   pane.copy_mode.move:
--     name: Move Copy Mode Cursor
--     desc: Moves copy mode's cursor by a character, word, line, screen, or paragraph, or scrolls the view a row. `to` is required and one of `left`, `right`, `up`, `down`, `word_forward`, `word_backward`, `word_end`, `big_word_forward`, `big_word_backward`, `big_word_end`, `line_start`, `line_first_non_blank`, `line_end`, `screen_top`, `screen_middle`, `screen_bottom`, `half_page_up`, `half_page_down`, `page_up`, `page_down`, `scroll_up`, `scroll_down`, `history_top`, `history_bottom`, `paragraph_backward`, or `paragraph_forward`. `count` is an integer. How many times to repeat the motion. The default is the count typed before it, or 1. `select` is a boolean. Whether to start a character selection at the cursor when there isn't one, so the motion extends it, as Shift with a movement key does in Windows Terminal's mark mode. The default is false.
--     shortcut:
--     - h
--     - left
--     - l
--     - right
--     - k
--     - up
--     - j
--     - down
--     - w
--     - b
--     - e
--     - shift+w
--     - shift+b
--     - shift+e
--     - '0'
--     - home
--     - shift+6
--     - shift+4
--     - end
--     - shift+h
--     - shift+m
--     - shift+l
--     - ctrl+u
--     - ctrl+d
--     - ctrl+b
--     - pageup
--     - ctrl+f
--     - pagedown
--     - ctrl+y
--     - ctrl+e
--     - g
--     - shift+g
--     - shift+[
--     - shift+]
--     - shift+left
--     - shift+right
--     - shift+up
--     - shift+down
--     - alt+shift+left
--     - alt+shift+right
--     - shift+cmd+left
--     - shift+cmd+right
--     - shift+home
--     - shift+end
--     - shift+pageup
--     - shift+pagedown
--     - shift+cmd+up
--     - shift+cmd+down
--     tags: [pane]
--   pane.copy_mode.select:
--     name: Select in Copy Mode
--     desc: Starts or ends a character, line, or block selection at copy mode's cursor. `mode` is required and one of `char`, `line`, or `block`.
--     shortcut:
--     - v
--     - shift+v
--     - ctrl+v
--     tags: [pane]
--   pane.copy_mode.swap_ends:
--     name: Swap Copy Mode Selection Ends
--     desc: Moves copy mode's cursor to the other end of the selection.
--     shortcut: o
--     tags: [pane]
--   pane.copy_mode.yank:
--     name: Yank Copy Mode Selection
--     desc: Copies copy mode's selection to the clipboard and leaves copy mode.
--     shortcut:
--     - "y"
--     - enter
--     tags: [pane]
--   pane.copy_mode.copy_to_line_end:
--     name: Yank to End of Line in Copy Mode
--     desc: Copies from copy mode's cursor to the end of its line and leaves copy mode.
--     shortcut: shift+d
--     tags: [pane]
--   pane.copy_mode.search:
--     name: Search in Copy Mode
--     desc: Searches the scrollback from copy mode's cursor. `direction` is required and one of `forward` or `backward`.
--     shortcut:
--     - "/"
--     - shift+/
--     tags: [pane]
--   pane.copy_mode.search_again:
--     name: Repeat Copy Mode Search
--     desc: Moves copy mode's cursor to the next or previous match of the last search. `direction` is required and one of `same` or `opposite`.
--     shortcut:
--     - "n"
--     - shift+n
--     tags: [pane]
--   pane.copy_mode.find:
--     name: Find Character in Copy Mode
--     desc: Moves copy mode's cursor to the character typed next, in the cursor's line. `direction` is required and one of `forward` or `backward`. `till` is a boolean. Whether to stop one character short of the match. The default is false.
--     shortcut:
--     - f
--     - shift+f
--     - t
--     - shift+t
--     tags: [pane]
--   pane.copy_mode.find_again:
--     name: Repeat Copy Mode Character Find
--     desc: Repeats the last character search in the cursor's line. `direction` is required and one of `same` or `opposite`.
--     shortcut:
--     - ";"
--     - ","
--     tags: [pane]
--   pane.copy_mode.count:
--     name: Type Copy Mode Count
--     desc: Adds a digit to the count that repeats copy mode's next motion. `digit` is a required integer. The digit to add to the count, from 0 through 9.
--     shortcut:
--     - '0'
--     - '1'
--     - '2'
--     - '3'
--     - '4'
--     - '5'
--     - '6'
--     - '7'
--     - '8'
--     - '9'
--     tags: [pane]
--   pane.send_key:
--     name: Send Key
--     desc: Sends one key to the focused terminal, as if it had been pressed there. `key` is a required string. The key to send, written the way a key binding is, such as "ctrl+u".
--     shortcut:
--     - cmd+backspace
--     - cmd+left
--     - cmd+right
--     - alt+left
--     - alt+right
--     tags: [pane]
--   client.prompt.previous:
--     name: Jump to Previous Prompt
--     shortcut: cmd+up
--     tags: [pane]
--   client.prompt.next:
--     name: Jump to Next Prompt
--     shortcut: cmd+down
--     tags: [pane]
--   client.scroll.page_up:
--     name: Scroll Page Up
--     shortcut: cmd+pageup
--     tags: [pane]
--   client.scroll.page_down:
--     name: Scroll Page Down
--     shortcut: cmd+pagedown
--     tags: [pane]
--   client.scroll.top:
--     name: Scroll to Top
--     desc: Scrolls the focused pane to the start of its scrollback.
--     shortcut: cmd+home
--     tags: [pane]
--   client.scroll.bottom:
--     name: Scroll to Bottom
--     desc: Scrolls the focused pane back to its latest output.
--     shortcut: cmd+end
--     tags: [pane]
--   client.quick_look:
--     name: Quick Look
--     desc: Previews the files and web links on screen in Quick Look.
--     shortcut: cmd+y
--     tags: [pane]
--   client.find.open:
--     name: Find…
--     shortcut: cmd+f
--     tags: [find]
--   client.find.next:
--     name: Find Next
--     shortcut: cmd+g
--     tags: [find]
--   client.find.previous:
--     name: Find Previous
--     shortcut: shift+cmd+g
--     tags: [find]
--   client.font.increase:
--     name: Increase Font Size
--     shortcut:
--     - shift+cmd+=
--     - cmd+=
--     tags: [view]
--   client.font.decrease:
--     name: Decrease Font Size
--     shortcut: cmd+-
--     tags: [view]
--   client.font.reset:
--     name: Reset Font Size
--     shortcut: cmd+[Digit0]
--     tags: [view]
--   client.sidebar.toggle:
--     name: Toggle Sidebar
--     shortcut: cmd+/
--     tags: [view]
--   client.sidebar.activity.toggle:
--     name: Toggle Activity
--     shortcut: cmd+.
--     tags: [view]
--   client.sidebar.filter.focus:
--     name: Focus Tab Filter
--     shortcut: alt+cmd+f
--     tags: [view]
--   client.tab_style.toggle:
--     name: Toggle Toolbar Layout
--     shortcut: shift+cmd+s
--     tags: [view]
--   client.toolbar.reveal:
--     name: Reveal Toolbar
--     shortcut: alt+cmd+t
--     tags: [view]
--   client.pane_header.reveal:
--     name: Reveal Pane Header
--     shortcut: alt+shift+cmd+t
--     tags: [view]
