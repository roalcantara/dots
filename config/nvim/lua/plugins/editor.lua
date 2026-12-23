-- https://lazyvim.org/plugins/editor
return {
  -- search/replace in multiple files
  { 'MagicDuck/grug-far.nvim', enabled = false },
  -- Finds and lists all of the TODO, HACK, BUG, etc comment in your project and loads them into a browsable list.
  { 'folke/todo-comments.nvim', enabled = false },
  -- Free <C-Space> (LazyVim maps it to flash's treesitter selection) for LSP hover
  { 'folke/flash.nvim', keys = { { '<c-space>', mode = { 'n', 'o', 'x' }, false } } },
}