-- Declarative Rex actions: one table entry per shortcut, turned into a rex.action plus a rex.bind.
-- Docs: https://www.superlogical.com/rex/docs/customize/actions
--       https://www.superlogical.com/rex/docs/customize/custom-ui
--       https://www.superlogical.com/rex/docs/reference/lua
-- Helpers adapted from https://github.com/smnatale/dotfiles/blob/main/rex/.config/rex/util.lua
--
-- An action runs three steps: ask -> build a command -> send it somewhere.
--
--   ["cmd+\\"] = { action = "client.sidebar.toggle", unbind = "cmd+/" },  -- rebind an existing action
--                                      -- (args = {...} passes arguments; unbind = old key(s) to free)
--
--   ["alt+cmd+p"] = {                  -- the shortcut; use a list entry with `key = ...` (or none) instead
--     name  = "open_project",          -- optional: derived from title ("Open Project" -> open_project)
--     title = "Open Project",          -- required: shown in the command palette
--     description, category, keywords  -- optional: passed to rex.action as is
--
--     -- 1. ask (optional, at most one). The answer is `{}` in run/cwd/label.
--     input = { title, placeholder, value, confirm },
--     pick  = { title, placeholder, items, multiple, allow_other, confirm },
--       -- items: a list (strings or { id, title, subtitle, icon, detail }),
--       --        a shell line whose stdout lines become items ("fd -t d -d 1 . ~/Work"),
--       --        or function(ctx) returning a list.
--       -- item:  optional function(line) -> item, to shape items read from a shell line.
--
--     -- 2. command (optional). Without it, `open` starts an interactive shell.
--     run = "git switch -c {}",        -- shell line; `{}` is the answer, shell-quoted
--     run = { "git", "switch", "-c" }, -- argv; the answer is appended unless an element has `{}`
--     run = function(answer, ctx) end, -- returns a line/argv, or nil when it did the work itself
--
--     -- 3. destination. window (default), right, left, down, up, float, prompt, background, clipboard
--     open  = "right",
--     cwd   = "{}" | "~/Work" | "focused" (default) | function(answer, ctx),
--     label = "logs: {}",              -- pane (and window) label
--     size  = 0.4 | function(ctx) -> 0..1, -- split: the new pane's share, 0..1 (default 0.5)
--     bounds = { x, y, w, h },         -- float: fractions of the window (default 0.1, 0.1, 0.8, 0.8)
--     keep  = true,                    -- keep the pane open after the command exits, to read its output
--     shell = true,                    -- type the command into a new interactive shell instead (you land at a prompt)
--     focus = false,                   -- don't focus the new pane/window (default true)
--     zoom  = true,                    -- zoom the new pane
--     into  = "prompt",                -- type what the command prints at the cursor of the pane the action
--                                      -- started from, without Return: background runs it unseen, a pane
--                                      -- (float, split, window) lets it be interactive, like fzf
--     span  = true,                    -- split: the new pane spans the whole tab, not just the focused pane
--     toggle = true,                   -- close the tab's pane with this `label` if it's open, else open it
--     enter = false,                   -- prompt: type the line without pressing Return
--   }
--
-- Every generated action takes an optional `value` argument that replaces the question, so it runs
-- from the CLI without a person: `rex do open_project value=~/Work/dots`.

local M = {}

M.terminal = "com.superlogical.terminal"
M.flavor = M.terminal .. ".shell"
-- seconds a split waits for the app to receive the new pane before asking the app to focus it
M.focus_delay = 0.3
M.home = os.getenv("HOME")
M.shell = os.getenv("SHELL") or "/bin/zsh"
-- the server runs with launchd's bare PATH (/usr/bin:/bin:…), and zsh adds Homebrew only in .zshrc,
-- which `zsh -lc` doesn't read: so every command gets this PATH (config/zsh/opt/rc.d/env.zsh, abridged)
M.path = table.concat({
  M.home .. "/.local/bin",
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  M.home .. "/.local/share/mise/shims",
  os.getenv("PATH") or "/usr/bin:/bin:/usr/sbin:/sbin",
}, ":")

-- argv running line in a login shell with M.path
function M.argv(line)
  return { M.shell, "-lc", "export PATH=" .. M.quote(M.path) .. "; " .. line }
end

local SPLITS = {
  right = { direction = "horizontal", side = "after" },
  left = { direction = "horizontal", side = "before" },
  down = { direction = "vertical", side = "after" },
  up = { direction = "vertical", side = "before" },
}

-- ---------------------------------------------------------------------------
-- small helpers
-- ---------------------------------------------------------------------------

-- `~` or `~/x` expanded to the home directory
function M.expand(path)
  if path == "~" or path:sub(1, 2) == "~/" then
    return M.home .. path:sub(2)
  end
  return path
end

-- path with the home directory shortened to ~
function M.tilde(path)
  if path:sub(1, #M.home) == M.home then
    return "~" .. path:sub(#M.home + 1)
  end
  return path
end

-- s quoted for a POSIX shell, left bare when it is plainly safe
function M.quote(s)
  s = tostring(s)
  if s:sub(1, 2) == "~/" then
    return "~/" .. M.quote(s:sub(3)) -- keep ~ outside the quotes so the shell expands it
  end
  if s:match("^[%w%._/%-+=:@,]+$") then
    return s
  end
  return "'" .. s:gsub("'", "'\\''") .. "'"
end

-- argv joined into one shell line
function M.join(argv)
  local out = {}
  for i, a in ipairs(argv) do
    out[i] = M.quote(a)
  end
  return table.concat(out, " ")
end

-- the answer as shell text: a list of picks becomes space-separated quoted words
local function shell_answer(answer)
  if type(answer) == "table" then
    return M.join(answer)
  end
  return M.quote(answer)
end

-- template with `{}` replaced by the answer (quoted for the shell when quote is set)
function M.fill(template, answer, quote)
  if answer == nil or not template:find("{}", 1, true) then
    return template
  end
  local text = quote and shell_answer(answer) or
      tostring(type(answer) == "table" and table.concat(answer, " ") or answer)
  return (template:gsub("{}", function()
    return text
  end))
end

-- runs a shell line through a login shell and returns its stdout, raising what it printed if it fails
-- ---------------------------------------------------------------------------
-- debug log: rex.log does nothing in the config file, so append to a file instead
-- turn on with `util.debug = true` in actions.lua, then: tail -f ~/.local/state/rex/actions.log
-- action failures also reach macOS's log:
--   log show --last 10m --predicate 'subsystem == "com.superlogical.rex" && category == "Actions"'
-- ---------------------------------------------------------------------------

M.debug = false
M.logfile = (os.getenv("XDG_STATE_HOME") or (M.home .. "/.local/state")) .. "/rex/actions.log"

local function show(v)
  if type(v) == "table" then
    return rex.json.encode(v)
  end
  return tostring(v)
end

-- appends "time [action] what: value" to M.logfile when M.debug is on
function M.log(name, what, value)
  if not M.debug then
    return
  end
  local f = io.open(M.logfile, "a")
  if f then
    f:write(os.date("%H:%M:%S"), " [", name or "-", "] ", what, value ~= nil and (": " .. show(value)) or "", "\n")
    f:close()
  end
end

-- runs a shell line through a login shell and returns its stdout, raising what it printed if it fails
function M.sh(line, opts)
  local cwd = opts and opts.cwd
  local r, err = rex.exec(M.argv(line), opts)
  M.log(nil, "sh", { line = line, cwd = cwd or "(rex's own)", ok = r and r.ok, code = r and r.code, err = err })
  if r == nil then
    error(err, 0)
  end
  if not r.ok then
    local out = r.stderr ~= "" and r.stderr or r.stdout
    out = (out ~= "" and out or ("exit " .. r.code)):gsub("%s+$", "")
    error(out .. "\n(ran `" .. line .. "` in " .. (cwd and M.tilde(cwd) or "Rex's own directory: no cwd known") .. ")", 0)
  end
  return r.stdout
end

-- the current directory of a process, read with lsof
local function proc_cwd(pid)
  local r = rex.exec({ "/usr/sbin/lsof", "-a", "-d", "cwd", "-Fn", "-p", tostring(pid) })
  return r and r.ok and r.stdout:match("\nn([^\n]+)") or nil
end

-- the deepest process under pid, following the last child: login -> zsh -> lig -> zsh -> (nvim)
local function leaf(pid)
  for _ = 1, 8 do
    local r = rex.exec({ "/usr/bin/pgrep", "-P", tostring(pid) })
    local child = r and r.ok and r.stdout:match("(%d+)%s*$")
    if not child then
      break
    end
    pid = child
  end
  return pid
end

-- the focused pane's directory and where it came from: what its shell reported (OSC 7),
-- else the foreground process's cwd, else the cwd of the deepest process under the pane's program
function M.focused_cwd(ctx)
  if not ctx.block_id then
    M.log(nil, "cwd", "no focused pane")
    return nil
  end
  local pwd = rex.block.call(M.terminal, "pwd", { block_id = ctx.block_id })
  if pwd and pwd.pwd then
    M.log(nil, "cwd from shell (OSC 7)", pwd.pwd)
    return (pwd.pwd:gsub("^file://[^/]*", ""):gsub("%%(%x%x)", function(h)
      return string.char(tonumber(h, 16))
    end))
  end
  local proc = rex.block.call(M.terminal, "process", { block_id = ctx.block_id })
  M.log(nil, "no OSC 7; process", proc)
  if proc and proc.foreground and proc.foreground.cwd then
    return proc.foreground.cwd
  end
  local top = proc and (proc.child or proc.foreground)
  if top and top.pid then
    local pid = leaf(top.pid)
    local cwd = proc_cwd(pid)
    M.log(nil, "cwd from process tree", { pid = pid, cwd = cwd })
    return cwd
  end
end

-- name derived from a title: "Git: New Branch…" -> "git_new_branch"
local function slug(title)
  return (title:lower():gsub("[^%w]+", "_"):gsub("^_+", ""):gsub("_+$", ""))
end

-- ---------------------------------------------------------------------------
-- step 1: ask
-- ---------------------------------------------------------------------------

local function resolve_items(spec, ctx)
  local items = spec.items
  if type(items) == "function" then
    items = items(ctx)
  elseif type(items) == "string" then
    local list = {}
    for line in M.sh(items):gmatch("[^\n]+") do
      list[#list + 1] = spec.item and spec.item(line) or { id = line, title = M.tilde(line) }
    end
    items = list
  end
  return items or {}
end

-- asks the question an action declares; returns the answer, or nil when cancelled
-- (never call this through pcall: rex.ui can't pause there)
local function ask(def, ctx)
  local spec, prompt = def.input, rex.ui.input
  if def.pick then
    spec, prompt = {}, rex.ui.pick
    for k, v in pairs(def.pick) do
      if k ~= "item" then
        spec[k] = v
      end
    end
    spec.title = spec.title or def.title
    spec.items = resolve_items(def.pick, ctx)
  elseif spec then
    spec.title = spec.title or def.title
  end
  local answer, why, detail = prompt(spec)
  if answer == nil then
    if why ~= "cancelled" then
      error(def.name .. ": couldn't ask: " .. why .. (detail and (", " .. detail) or ""), 0)
    end
    return nil
  end
  if type(answer) == "table" and answer.text then -- allow_other
    answer = answer.text
  end
  return answer
end

-- ---------------------------------------------------------------------------
-- step 2: build the command line
-- ---------------------------------------------------------------------------

-- returns the shell line to run, false when run did the work itself, or nil for "just a shell"
local function build(def, answer, ctx)
  local run = def.run
  if type(run) == "function" then
    run = run(answer, ctx)
    if run == nil then
      return false
    end
  end
  if run == nil then
    return nil
  end
  if type(run) == "table" then
    local argv, used = {}, false
    for i, a in ipairs(run) do
      if a:find("{}", 1, true) then
        used = true
      end
      argv[i] = M.fill(a, answer, false)
    end
    if answer ~= nil and not used then
      for _, a in ipairs(type(answer) == "table" and answer or { answer }) do
        argv[#argv + 1] = a
      end
    end
    return M.join(argv)
  end
  return M.fill(run, answer, true)
end

-- ---------------------------------------------------------------------------
-- step 3: send it somewhere
-- ---------------------------------------------------------------------------

local function resolve_cwd(def, answer, ctx)
  local spec, cwd = def.cwd or "focused", nil
  if type(spec) == "function" then
    cwd = spec(answer, ctx)
  elseif spec == "focused" then
    cwd = M.focused_cwd(ctx)
  else
    cwd = M.fill(spec, answer, false)
  end
  return cwd and M.expand(cwd)
end

local function layout(def, line, cwd, label)
  local options = { cwd = cwd }
  if line and def.shell then
    options.initial_input = line .. "\n"
  elseif line then
    options.command = M.argv(line)
    if def.keep then
      options.exit = { on_completion = false }
    end
  end
  return rex.layout.block({ flavor = M.flavor, options = options, label = label })
end

local function check(res, err)
  if err ~= nil then
    error(err, 0)
  end
  return res
end

local open = {}

function open.window(def, line, cwd, label, ctx)
  local res = check(rex.session.new_window({
    layout = layout(def, line, cwd, label),
    window_label = label,
    focus = def.focus ~= false,
  }))
  -- focus only makes it the server's active window; the app keeps showing its own tab until told
  if def.focus ~= false and res.window_id then
    -- pcall: queue raises when no app ran the action (rex do from a plain shell); there's nothing to show then
    pcall(rex.client.queue, "session.select", { session_id = ctx.session_id, window_id = res.window_id })
  end
  return res
end

function open.float(def, line, cwd, label)
  return check(rex.session.new_layer({
    bounds = def.bounds or { 0.1, 0.1, 0.8, 0.8 },
    layout = layout(def, line, cwd, label),
    focus = def.focus ~= false,
  }))
end

-- the tab holding the focused pane, from the session's view
local function focused_window(ctx)
  local view = ctx.block_id and rex.session.view({})
  for _, win in ipairs(view and view.windows or {}) do
    for _, layer in ipairs(win.layers or {}) do
      for _, b in ipairs(layer.blocks or {}) do
        if b.block_id == ctx.block_id then
          return win
        end
      end
    end
  end
end

-- the top of the tab's tiled layout: its root split, or its only pane
local function tab_root(ctx)
  local win = focused_window(ctx)
  for _, layer in ipairs(win and win.layers or {}) do
    if layer.kind == "tiled" and layer.layout then
      return layer.layout.split and layer.layout.split.split_id or layer.layout.block_id
    end
  end
  return ctx.block_id
end

-- the pane labelled label in the focused pane's tab (or anywhere in the session when nothing is focused)
local function find_labelled(label, ctx)
  local list = rex.session.list_blocks({})
  local here = nil
  for _, b in ipairs(list and list.blocks or {}) do
    if b.block_id == ctx.block_id then
      here = b.window_id
    end
  end
  for _, b in ipairs(list and list.blocks or {}) do
    if b.label == label and b.placement == "placed" and (here == nil or b.window_id == here) then
      return b.block_id
    end
  end
end

function open.split(def, line, cwd, label, ctx)
  local s = SPLITS[def.open]
  local size = def.size or 0.5
  if type(size) == "function" then size = size(ctx) end
  local res = check(rex.session.new_split({
    anchor_id = def.span and tab_root(ctx) or ctx.block_id,
    direction = s.direction,
    side = s.side,
    ratio = s.side == "after" and (1 - size) or size, -- ratio is the "before" part's share
    layout = layout(def, line, cwd, label),
    focus = def.focus ~= false,
  }))
  if def.focus ~= false then
    -- new_split's focus moves only the server's focus: the app keeps its own, and follows only its own
    -- actions. A queued pane.focus runs once the action returns, but the app must have the new pane by
    -- then, so wait a moment first (an action waiting on a command doesn't hold Rex up; rex.sleep is
    -- missing in the config file). pcall: queue raises when no app ran the action.
    rex.exec({ "/bin/sleep", tostring(M.focus_delay) })
    pcall(rex.client.queue, "pane.focus", { direction = def.open })
  end
  return res
end

function open.prompt(def, line, _, _, ctx)
  return check(rex.block.call(M.terminal, "write", {
    block_id = ctx.block_id,
    data = line .. (def.enter == false and "" or "\r"),
  }))
end

function open.background(_, line, cwd)
  return { output = M.sh(line, { cwd = cwd, timeout = 25 }) } -- an action has 30s in all
end

function open.clipboard(_, line, cwd)
  local out = M.sh(line, { cwd = cwd, timeout = 25 }):gsub("\n$", "")
  M.sh("pbcopy", { stdin = out })
  return { copied = out }
end

local NEEDS_LINE = { prompt = true, background = true, clipboard = true }

-- types text at the origin pane's cursor
local function type_at(ctx, text)
  return check(rex.block.call(M.terminal, "write", { block_id = ctx.block_id, data = text }))
end

-- into = "prompt": the pane's command sends its output back to the origin pane once it exits
local function send_back(line, ctx)
  local rex_cli = '"$REX_BIN_DIR/rex"' -- set in every Rex terminal
  return "out=$(" .. line .. ') && [ -n "$out" ] && ' .. rex_cli .. " send -b " .. M.quote(ctx.block_id) .. ' -- "$out"'
end

-- ---------------------------------------------------------------------------
-- the action
-- ---------------------------------------------------------------------------

local function perform(def, ctx, args)
  M.log(def.name, "run", { ctx = ctx, args = args })
  local answer = args.value
  if answer == nil and (def.input or def.pick) then
    answer = ask(def, ctx)
    if answer == nil then
      M.log(def.name, "cancelled")
      return -- cancelled
    end
  end
  M.log(def.name, "answer", answer)

  local line = build(def, answer, ctx)
  if line == false then
    return -- run did the work itself
  end

  local where = def.open or "window"
  if NEEDS_LINE[where] and not line then
    error(def.name .. ": open = '" .. where .. "' needs run", 0)
  end
  local cwd = resolve_cwd(def, answer, ctx)
  local label = def.label and M.fill(def.label, answer, false)
  M.log(def.name, "open", { where = where, line = line, cwd = cwd, label = label })

  if def.toggle then
    local open_id = find_labelled(label, ctx)
    if open_id then
      M.log(def.name, "toggle: closing", open_id)
      check(rex.call("block.close", { session_id = ctx.session_id, block_id = open_id }))
      return
    end
  end

  if def.into == "prompt" then
    if not ctx.block_id then
      error(def.name .. ": into = 'prompt' needs a focused pane", 0)
    end
    if where == "background" then
      type_at(ctx, (M.sh(line, { cwd = cwd, timeout = 25 }):gsub("\n+$", "")))
      return
    end
    line = send_back(line, ctx)
  end

  local res = (SPLITS[where] and open.split or open[where])(def, line, cwd, label, ctx)
  M.log(def.name, "done", res)

  if def.zoom and res and res.block_ids then
    rex.session.zoom_block({ block_id = res.block_ids[1], zoom = true })
  end
  if NEEDS_LINE[where] then
    return res
  end
end

local function validate(def)
  assert(type(def.title) == "string", "rex action: title is required")
  local where = def.open or "window"
  assert(open[where] or SPLITS[where], def.title .. ": unknown open = '" .. tostring(where) .. "'")
  assert(not (def.input and def.pick), def.title .. ": use input or pick, not both")
  assert(not def.toggle or def.label, def.title .. ": toggle needs a label, to find the pane again")
  assert(def.into == nil or (def.into == "prompt" and def.run and where ~= "prompt" and where ~= "clipboard"),
    def.title .. ": into = 'prompt' needs run, and open = background or a pane")
end

-- the key(s) of an entry as a list: key is a string, a list of strings, or nil
local function keys(key)
  return type(key) == "table" and key or { key }
end

-- binds key(s) to an action by name; a binding overrides the app's default for its key, no unbind needed
-- (unbinding a key the file never bound warns "nothing is bound to …" on every reload)
local function bind(key, action, args)
  for _, k in ipairs(keys(key)) do
    rex.bind(k, action, args)
  end
end

-- rebinds an existing action: { action = "client.sidebar.toggle", unbind = "cmd+/", args = {...} }
-- unbind frees the old key(s), only where they're bound to this action. They have to be named:
-- rex.bindings() sees this file's bindings only, never the app's defaults
function M.rebind(def, key)
  key = key or def.key
  assert(key, def.action .. ": rebinding needs a key")
  for _, k in ipairs(keys(def.unbind)) do
    rex.unbind(k, def.action)
  end
  bind(key, def.action, def.args)
  return def.action
end

-- defines one action and binds its key(s); key is a string, a list of strings, or nil
function M.define(def, key)
  if def.action then
    return M.rebind(def, key)
  end
  validate(def)
  def.name = def.name or slug(def.title)
  rex.action({
    name = def.name,
    title = def.title,
    description = def.description,
    category = def.category,
    keywords = def.keywords,
    args = { value = "any?" },
    run = function(ctx, args)
      return perform(def, ctx, args)
    end,
  })
  bind(key or def.key, def.name)
  return def.name
end

-- defines every action of a table: ["shortcut"] = def entries, and list entries with an optional `key`
function M.setup(actions)
  for k, def in pairs(actions) do
    M.define(def, type(k) == "string" and k or nil)
  end
end

return M
