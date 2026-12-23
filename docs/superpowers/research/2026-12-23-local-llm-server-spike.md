---
title: "A resident local LLM server on a 16 GB Mac"
category: "Platform & Infrastructure"
status: "🟡 In Progress"
priority: "Medium"
timebox: "2 days"
created: 2026-12-23
updated: 2026-12-23
owner: "roalcantara"
tags: ["technical-spike", "platform", "research", "llm", "mlx", "macos"]
---

# A resident local LLM server on a 16 GB Mac

Stars, last push and releases are from the GitHub API on 2026-12-23. Comes before the PoC of
[`2026-12-23-commit-message-tools-spike.md`](2026-12-23-commit-message-tools-spike.md): its latency numbers and its
"keep our own command" argument both depend on this answer.

## Summary

**Spike Objective:** Pick how a local model stays loaded between requests, or decide that it should not.

**Why This Matters:** Today the nvim `mlx` provider starts `uvx mlx_lm.generate` per request and loads the model each
time; nothing stays in memory. A resident server would cut that wait, and it would turn MLX into an OpenAI-compatible
endpoint that every tool can use (commit CLIs, zsh-ai, aichat), not only our Lua chain.

**Timebox:** 2 days (survey done in one session; measurements open).

**Decision Deadline:** Before the commit-message PoC runs.

## Research Question(s)

**Primary Question:** Which server keeps a small model ready on this Mac without holding memory the rest of the day?

**Secondary Questions:**

- How much RAM does a resident 2–4B 4-bit model cost, and does the server free it when idle (TTL)?
- How much faster is a warm request than today's per-request load?
- Does it run the models we already use (`Jundot/gemma-4-E2B-it-oQ4e-mtp`, `mlx-community/Qwen3-4B-Instruct-2507-4bit`)?
- Can it start from the repo (Brewfile, `brew services` or launchd) without a GUI?

## Investigation Plan

### Research Tasks

- [x] Survey MLX servers and general local servers with an MLX engine
- [x] Check what the repo already has (providers, models, bootstrap)
- [ ] Measure on this Mac: idle RAM, RAM after TTL, cold and warm latency on a ~4k-token commit prompt
- [x] Document findings and recommendation

### Success Criteria

**This spike is complete when:**

- [x] Each candidate is checked against the criteria below
- [x] A recommendation is documented
- [ ] Measurements exist for today's per-request path and for the top two servers

## Technical Context

**This Mac:** MacBook Air M3 (`Mac15,12`), **16 GB**, macOS 27.3. Apple's on-device model gets an 8192-token context on
this combination (4096 on M1/M2 or macOS 26), double what the `fm` comment in
[`commits.lua`](../../../config/nvim/lua/core/ui/git/commits.lua) assumes.

**Already in the repo:**

- [`providers/mlx/api.lua`](../../../config/nvim/lua/core/opt/llm/providers/mlx/api.lua): one-shot `uvx --from mlx-lm==0.32.2 mlx_lm.generate`, models read from `~/.omlx/models`.
- [`providers/omlx/api.lua`](../../../config/nvim/lua/core/opt/llm/providers/omlx/api.lua): oMLX at `localhost:8000`,
  same two models, smaller one as fallback because "oMLX refuses a model that does not fit its dynamic memory ceiling".
- [`.mise/tasks/bootstrap/omlx/models.sh`](../../../.mise/tasks/bootstrap/omlx/models.sh): downloads the models once
  `/Applications/oMLX.app` is "installed by hand"; the Brewfile has only `hf`.
- Decision (2026-12-23): oMLX, from the Brewfile's last tier (`mas` + Xcode, the `jundot/omlx` tap by URL, the formula
  with `with-custom-kernel` and `restart_service`); `models.sh` now also accepts a Homebrew `omlx`.

**Criteria:**

1. **Idle memory:** unloads after a TTL, or holds little; this is a 16 GB laptop.
2. **Our models:** MLX safetensors, including the oQ4e + MTP Gemma.
3. **Headless, from the repo:** a Homebrew formula and `brew services` or a launchd plist; no GUI needed.
4. **OpenAI-compatible:** so other tools can share it.
5. **Licence and upkeep:** clear licence, active releases.

## Research Findings

### Investigation Results

| Server | ★ / last push | Idle memory | Our models | Headless install | APIs | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| [oMLX](https://github.com/jundot/omlx) | 26154 / 2026-12-23 (v0.8.8, 2026-12-21) | **Per-model TTL**, LRU eviction, `--memory-guard` (default ceiling RAM − 8 GB ≈ 8 GB here) | **Yes**: its own oQ quants; the repo's models come from its ecosystem | `brew install jundot/omlx/omlx`, `brew services`, `--headless` | OpenAI, Anthropic | **SSD prefix cache** survives restarts; Python 3.11–3.13; Apache-2.0 |
| [mlx-serve](https://github.com/ddalcu/mlx-serve) | 2954 / 2026-12-22 (v26.12.6, 2026-12-18) | Loads on demand; **TTL not documented** | Any MLX architecture it supports, plus GGUF; oQ4e/MTP not mentioned | `brew install mlx-serve` (CLI only); service mode not documented | OpenAI (chat, completions, Responses), Anthropic, **Ollama**, one port (11234) | Zig, no Python; macOS 26.2+; licence unclear (README MIT, GitHub "NOASSERTION"); telemetry not documented |
| [Ollama](https://github.com/ollama/ollama) | 191105 / 2026-12-23 | `keep_alive`, 5 min default, per request | MLX engine by default on Apple Silicon since v0.40 for supported architectures; **own model store**, not `~/.omlx/models` | Homebrew, `brew services` | Ollama, OpenAI | Uses MTP heads since v0.32.6; a third-party guide says MLX turns on automatically only with 32 GB+ (unverified) |
| [LM Studio / llmster](https://lmstudio.ai/docs/api/headless) | lms CLI 5515 / 2026-12-22 | JIT load, **60 min TTL**, auto-evict to 1 model | MLX engine | `lms daemon up`; app is proprietary | OpenAI | Closed-source core |
| [mlx_lm.server](https://github.com/ml-explore/mlx-lm) | 8055 / 2026-12-17 | **None**: one model, held until stopped | Yes (what `mlx` already uses) | `uvx`, own launchd plist | OpenAI | Pair with [llama-swap](https://github.com/mostlygeek/llama-swap) (6583★) for TTL and model swapping |
| [Apfel](https://github.com/Arthur-Ficial/apfel) | 6677 / 2026-12-13 | **System-managed** (Apple's model) | Apple's model only | `brew services start apfel` | OpenAI (port **11434**, Ollama's) | Also a one-shot CLI; not a host for MLX models |

Others seen, not shortlisted: [vllm-mlx](https://github.com/waybarrios/vllm-mlx) (1680★),
[mlx-omni-server](https://github.com/madroidmaq/mlx-omni-server) (744★, last push 2026-05),
[mlx-openai-server](https://github.com/cubist38/mlx-openai-server) (363★).

**Findings:**

- **oMLX meets all five criteria on paper**, and the repo is already built around it: its model folder, its provider,
  its bootstrap task. Only its install is still manual (the `.app`); a Homebrew formula now exists.
- **Its SSD prefix cache suits the commit prompt:** the system part (rules, recent subjects, scopes) repeats between
  runs, so only the diff needs a fresh prefill.
- **mlx-serve's strengths** are no Python and serving the Ollama API too, so Ollama-only tools work unchanged. It
  documents neither idle unload nor service mode, and its licence needs checking.
- **Ollama** has the widest tool support and a clean `keep_alive`, but keeps its own model store (a second copy of
  each model) and its MLX path on 16 GB is unclear.
- **Apfel is not a choice between servers:** it fronts Apple's model, which the system holds anyway. It stays the
  `fm` step. Its default port collides with Ollama's.

### Prototype/Testing Notes

Setup state on 2026-12-23:

- **Done:** Xcode 27.3 (`mas get 497799835`); the three models in `~/.omlx/models` (Gemma 3.6 GB, Qwen3 2.1 GB,
  parakeet 2.3 GB); the `jundot/omlx` tap.
- **Left (by hand):** `sudo xcode-select -s /Applications/Xcode.app`, `sudo xcodebuild -license accept`,
  `xcodebuild -downloadComponent MetalToolchain`, then `brew bundle` for the oMLX entries.
- **Found on the way:** the formula stops at a 30 s `[y/N]` prompt when built without kernels, so an unattended
  install needs either the kernels (full Xcode + Metal toolchain) or `echo y`. `mise bootstrap` could declare the
  tap, the formula's options and Xcode (`mas:`), but has no ordering between packages, no Xcode license or Metal
  step and no `brew services`; kept in the Brewfile.
- **Measurements:** not started.

### External Resources

- [oMLX README](https://github.com/jundot/omlx) · [mlx-serve README](https://github.com/ddalcu/mlx-serve) ·
  [mlxserve.com](https://mlxserve.com)
- [LM Studio: idle TTL and auto-evict](https://lmstudio.ai/docs/app/api/ttl-and-auto-evict)
- [Ollama + Gemma on a Mac mini: auto-start and keep-alive (gist)](https://gist.github.com/greenstevester/fc49b4e60a4fef9effc79066c1033ae5)

## Decision

### Recommendation

**Chosen: oMLX, installed from Homebrew as a `brew services` service with a TTL; mlx-serve as the challenger.**
Confirm with the measurements before committing to it.

### Rationale

- Fits the 16 GB constraint with the strongest controls found (TTL, LRU, memory guard).
- No migration: same models, same folder, an existing provider.
- Moving from the manual `.app` to the formula makes it reproducible from the Brewfile.
- mlx-serve is the alternative if oMLX's Python stack or memory use disappoints; it must first show it can free memory
  when idle.

### Implementation Notes

- A model held for 1 hour after a commit is ~2–3 GB of a 16 GB machine; start with a short TTL (5–15 min) and measure
  the cold-start cost after expiry.
- With a server on, the nvim chain becomes `omlx` → `fm` → remote; `mlx` (one-shot) stays as the fallback when the
  server is down, or goes.
- Keep `brew services` per user (no root plist), and keep the server bound to localhost.

### Follow-up Actions

- [x] Download the models; install Xcode
- [ ] Finish the Xcode setup and install oMLX (by hand, see Prototype/Testing Notes)
- [ ] Measure: idle RSS with each model loaded, RSS after the TTL, first and warm latency on a commit prompt, against
      today's `mlx` path
- [ ] Repeat for mlx-serve if oMLX misses the memory or latency target; check its licence and network calls
- [ ] If adopted: Brewfile entry, `brew services` step in bootstrap, provider order in `commits.lua`, `fm` comment (8k)
- [ ] Then run the commit-message PoC against the chosen server

## Status History

| Date | Status | Notes |
| --- | --- | --- |
| 2026-12-23 | 🔴 Not Started | Spike created and scoped |
| 2026-12-23 | 🟡 In Progress | Survey done; provisional pick oMLX (Homebrew, TTL), mlx-serve as challenger; measurements open |
| 2026-12-23 | 🟡 In Progress | oMLX chosen; Brewfile entries, Xcode and models in place; oMLX install left by hand |

---

_Last updated: 2026-12-23 by Claude_
