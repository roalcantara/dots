--- @diagnostic disable: duplicate-set-field
local subject = require('core/vi/paths')

describe('#core.vi.paths', function()
  describe('is_executable()', function()
    it('calls vim.fn.executable with the command name and returns true when executable', function()
      -- Create a spy to track calls to vim.fn.executable
      local spy_calls = {}
      local original_executable = vim.fn.executable
      vim.fn.executable = function(name)
        table.insert(spy_calls, name)
        return 1
      end

      local result = subject.is_executable('git')

      -- Verify the function was called with the correct parameter
      assert.equal(1, #spy_calls)
      assert.equal('git', spy_calls[1])
      assert.is_true(result)

      -- Restore original function
      vim.fn.executable = original_executable
    end)

    it('calls vim.fn.executable with the command name and returns false when not executable', function()
      -- Create a spy to track calls to vim.fn.executable
      local spy_calls = {}
      local original_executable = vim.fn.executable
      vim.fn.executable = function(name)
        table.insert(spy_calls, name)
        return 0
      end

      local result = subject.is_executable('nonexistent')

      -- Verify the function was called with the correct parameter
      assert.equal(1, #spy_calls)
      assert.equal('nonexistent', spy_calls[1])
      assert.is_false(result)

      -- Restore original function
      vim.fn.executable = original_executable
    end)
  end)

  describe('homebrew_prefix', function()
    local original_prefix
    local original_has
    local original_paths
    local original_os

    before_each(function()
      original_prefix = vim.env.HOMEBREW_PREFIX
      original_has = vim.fn.has
      original_paths = package.loaded['core/vi/paths']
      original_os = package.loaded['core/etc/sys/os']
    end)

    after_each(function()
      vim.env.HOMEBREW_PREFIX = original_prefix
      vim.fn.has = original_has
      package.loaded['core/vi/paths'] = original_paths
      package.loaded['core/etc/sys/os'] = original_os
    end)

    local function load_with_os(is_mac)
      vim.env.HOMEBREW_PREFIX = nil
      vim.fn.has = function(feature)
        if is_mac then
          return feature == 'mac' and 1 or 0
        end
        return feature == 'unix' and 1 or 0
      end
      package.loaded['core/etc/sys/os'] = nil
      package.loaded['core/vi/paths'] = nil
      return require('core/vi/paths')
    end

    it('falls back to /home/linuxbrew/.linuxbrew on Linux when HOMEBREW_PREFIX is unset', function()
      local paths = load_with_os(false)
      assert.equal('/home/linuxbrew/.linuxbrew', paths.homebrew_prefix)
    end)

    it('falls back to /opt/homebrew on macOS when HOMEBREW_PREFIX is unset', function()
      local paths = load_with_os(true)
      assert.equal('/opt/homebrew', paths.homebrew_prefix)
    end)
  end)
end)
