-- Small models copy example values verbatim (issue numbers, footers),
-- so the only examples given are the repository's own subjects: those of the
-- commits that touched the changed files (their scope and type are the best
-- hint), else the most recent ones.
local MAX_CHANGES_CHARS = 12000
local RECENT_SUBJECTS = 12
local SIMILAR_PATHS = 10   -- changed files looked up
local SIMILAR_PER_PATH = 3 -- subjects taken per file
local SIMILAR_SUBJECTS = 10
local HISTORY_SUBJECTS = 300
local KNOWN_SCOPES = 15

local rules = [[
Rules:
- First line: <type>(<scope>): <Subject>, at most 50 characters in total
- Types: feat, fix, docs, style, ref, perf, test, build, ci, chore, revert
- Scope: exactly one lowercase word for the main area changed, never a list;
  prefer the scope earlier commits to these files used; omit it if no single area fits
- Subject: imperative mood, capitalized, no period
- Optionally a blank line and a short body explaining why
- Body: wrap every line at 70 characters
- If multiple changes exist, cover the primary one in the subject and mention others in the body
- Return ONLY the commit message: no markdown fences, no explanations, no alternatives]]

local exec_cmd = require('core/etc/sys/exec_cmd')

--- Run a git command, returning its output lines (empty on failure, e.g. no commits yet).
--- @param args string[]
--- @return string[]
local function git_lines(args)
  local ok, output = pcall(exec_cmd, vim.list_extend({ 'git' }, args))
  return (ok and output and output ~= '') and vim.split(output, '\n', { plain = true }) or {}
end

--- Subjects of the last commits that touched each path. A path without history
--- (a new file) takes its closest folder that has some.
--- @param paths string[]
--- @return string[]
local function similar_subjects(paths)
  local seen, subjects = {}, {}
  for _, path in ipairs(vim.list_slice(paths, 1, SIMILAR_PATHS)) do
    local found = {}
    while path and path ~= '' and path ~= '.' and #found == 0 do
      found = git_lines({ 'log', '-' .. SIMILAR_PER_PATH, '--format=%s', '--', path })
      local parent = vim.fs.dirname(path)
      path = parent ~= path and parent or nil
    end
    for _, subject in ipairs(found) do
      if not seen[subject] and #subjects < SIMILAR_SUBJECTS then
        seen[subject] = true
        table.insert(subjects, subject)
      end
    end
  end
  return subjects
end

--- How often each scope appears in the given subjects.
--- @param subjects string[]
--- @return table<string, integer>
local function count_scopes(subjects)
  local counts = {}
  for _, subject in ipairs(subjects) do
    local scope = subject:match('^%w+%(([^)]+)%)!?:')
    if scope and scope ~= '*' then
      counts[scope] = (counts[scope] or 0) + 1
    end
  end
  return counts
end

--- Scope names ordered by use, most used first.
--- @param counts table<string, integer>
--- @return string[]
local function top_scopes(counts)
  local names = vim.tbl_keys(counts)
  table.sort(names, function(a, b)
    return counts[a] == counts[b] and a < b or counts[a] > counts[b]
  end)
  return vim.list_slice(names, 1, KNOWN_SCOPES)
end

--- @class ConventionalCommitsInstructions
--- @field system string Instructions for the model
--- @field user string The changes to describe
--- @field hints { scopes: table<string, integer> } Inputs for format_conventional_commit

--- @return ConventionalCommitsInstructions|nil
return function()
  local changes, change_type = require('core/etc/git/get_changes')()
  if not changes or changes == '' then
    return nil
  end

  if #changes > MAX_CHANGES_CHARS then
    changes = changes:sub(1, MAX_CHANGES_CHARS) .. '\n[diff truncated]'
  end

  local subjects = git_lines({ 'log', '-' .. HISTORY_SUBJECTS, '--format=%s' })
  local scopes = count_scopes(subjects)
  local paths =
    git_lines(change_type == 'staged' and { 'diff', '--cached', '--name-only' } or { 'diff', '--name-only' })

  local system = 'You write git commit messages in the Conventional Commits style used by this repository.'
  local similar = similar_subjects(paths)
  if #similar > 0 then
    system = system
      .. '\nSubjects of earlier commits to these files; follow their type and scope where the change is alike:\n'
      .. table.concat(similar, '\n')
  elseif #subjects > 0 then
    system = system
      .. '\nRecent subjects from this repository, for style only:\n'
      .. table.concat(vim.list_slice(subjects, 1, RECENT_SUBJECTS), '\n')
  end
  local known = top_scopes(scopes)
  if #known > 0 then
    system = system .. '\nScopes this repository uses: ' .. table.concat(known, ', ')
  end

  return {
    system = system .. '\n\n' .. rules,
    user = ('Write the commit message for these %s changes:\n\n%s'):format(change_type, changes),
    hints = { scopes = scopes },
  }
end
