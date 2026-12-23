---
title: "Existing tools for repo-aware, local-first commit message generation"
category: "Architecture & Design"
status: "🟡 In Progress"
priority: "Medium"
timebox: "2 days"
created: 2026-12-23
updated: 2026-12-23
owner: "roalcantara"
tags: ["technical-spike", "architecture", "research", "nvim", "git", "llm"]
---

# Existing tools for repo-aware, local-first commit message generation

Stars and last push are from the GitHub API on 2026-12-23.

## Summary

**Spike Objective:** Decide whether `:GenerateGitCommit` ([`commits.lua`](../../../config/nvim/lua/core/ui/git/commits.lua))
should be replaced by an existing tool, or keep its own code and borrow techniques from others.

**Why This Matters:** The command's prompt and formatter hard-code this repo's rules (and drift from them: body 70 vs
`.quick-commitlint.json`'s 72, and a `git` type the hook rejects). The goal is a command that fits **any** repo's commit
shape and tooling. Building that in-house only makes sense if nothing existing does it.

**Timebox:** 2 days (research done in one session; the PoC below is open).

**Decision Deadline:** Before writing the design spec for the generic command.

## Research Question(s)

**Primary Question:** Is there a library, CLI, Neovim plugin or model that writes a commit message which follows the
current repo's own rules and tooling, runs on a local model first, and fills the buffer for editing instead of
committing?

**Secondary Questions:**

- How do existing tools learn a repo's rules: linter config, history, or neither?
- Does any tool check its output against the repo's linter or hooks, and retry?
- Are small fine-tuned commit models good enough to be the first, local step?
- What does the research say about prompting (exemplars, retrieval, history)?

## Investigation Plan

### Research Tasks

- [x] Survey CLIs (Node, Rust, Go) and their convention support
- [x] Survey Neovim plugins
- [x] Survey small fine-tuned models on Hugging Face
- [x] Survey papers on LLM commit message generation
- [ ] PoC: measure candidates on real history (see Follow-up Actions)
- [x] Document findings and recommendation

### Success Criteria

**This spike is complete when:**

- [x] Each requirement is checked against the leading tools
- [x] A clear recommendation is documented
- [ ] The PoC has numbers for the current command, the proposed techniques, and the best existing tool

## Technical Context

**Related Components:** [`commits.lua`](../../../config/nvim/lua/core/ui/git/commits.lua),
[`get_conventional_commits_instructions.lua`](../../../config/nvim/lua/core/etc/git/get_conventional_commits_instructions.lua),
[`format_conventional_commit.lua`](../../../config/nvim/lua/core/etc/git/format_conventional_commit.lua), the provider
chain (`mlx` → `fm` → race of `anthropic`/`openai`/`ollama`), and the `committer` subagent
([`committer.yaml`](../../../config/agents/agents/committer.yaml)), which reads repo rules at run time.

**Requirements** (from the conversation that led here):

1. **Any repo:** follows that repo's rules and tooling: commitlint, cog, gitmoji, ticket prefixes, plain subjects.
2. **Local first:** MLX and Apple's on-device model before any remote provider.
3. **Edit, don't commit:** the message lands in the `gitcommit` buffer.
4. **Checked:** the message passes the repo's own commit-msg check, or the gap is shown.

## Research Findings

### Investigation Results

#### CLIs

| Tool                                                                                           | ★ / last push  | Repo rules                                                                                                        | Local models                          | Prints message only                         | Checks output                                                 |
| ---------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------- | ------------------------------------------------------------- |
| [aicommits](https://github.com/Nutlope/aicommits)                                              | 9134 / 2026-10 | `--type` presets (conventional, gitmoji, plain…), `--prompt`                                                      | Ollama, LM Studio, OpenAI-compatible  | No (`--clipboard`, hook)                    | No                                                            |
| [OpenCommit](https://github.com/di-sukharev/opencommit)                                        | 7557 / 2026-12 | `OCO_PROMPT_MODULE=@commitlint`: runs the repo's commitlint config, caches the prompt in `.opencommit-commitlint` | Ollama, llama.cpp, OpenAI-compatible  | No (library only, conventional module only) | No                                                            |
| [lumen](https://github.com/jnsahaj/lumen)                                                      | 2945 / 2026-09 | `draft.commit_types`, `--context`                                                                                 | Ollama                                | **Yes** (`lumen draft`)                     | No                                                            |
| [gptcommit](https://github.com/zurawiki/gptcommit)                                             | 2409 / 2026-11 | None                                                                                                              | Self-hosted endpoint                  | Hook only                                   | No                                                            |
| [cz-git / czg](https://github.com/Zhengqbbb/cz-git)                                            | 1547 / 2026-12 | Reads commitlint's `header-max-length` and subject rules                                                          | Ollama via OpenAI-compatible endpoint | No (interactive)                            | Partly (commitlint prompts)                                   |
| [CodeGPT](https://github.com/appleboy/CodeGPT)                                                 | 1503 / 2026-12 | Templates                                                                                                         | OpenAI-compatible                     | Hook / CLI                                  | No                                                            |
| [aicommit2](https://github.com/tak-bro/aicommit2)                                              | 531 / 2026-12  | `type` (conventional, gitmoji), `systemPromptPath`                                                                | Ollama + remotes in parallel          | No (hook mode)                              | No                                                            |
| [lazycommit](https://github.com/m7medVision/lazycommit)                                        | 134 / 2026-11  | Prompt config                                                                                                     | OpenAI-compatible                     | Yes (for lazygit)                           | No                                                            |
| [Commitizen-Plugin-Commitlint-AI](https://github.com/ElsiKora/Commitizen-Plugin-Commitlint-AI) | 3 / 2026-05    | Commitlint rules                                                                                                  | Ollama                                | No (interactive wizard)                     | **Yes**: validates against commitlint, `validationMaxRetries` |
| [ghostcommit](https://github.com/Alessandro-Mac7/ghostcommit)                                  | 0 / 2026-02    | **Style from the last 50 commits**                                                                                | —                                     | —                                           | No                                                            |

General tools that can do it with a prompt we would own: [llm](https://github.com/simonw/llm) (★12984, `llm-mlx` and
`llm-ollama` plugins, templates) and [aichat](https://github.com/sigoden/aichat) (★10669, last release 2025-07).

#### Neovim plugins

| Plugin                                                                                                              | ★    | Notes                                                                        |
| ------------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------- |
| [codecompanion.nvim](https://github.com/olimorris/codecompanion.nvim)                                               | 6992 | `/commit` prompt in a general AI chat; Ollama; no repo rules                 |
| [aicommits.nvim](https://neovimcraft.com/plugin/404pilo/aicommits.nvim/)                                            | 17   | Conventional only, picker, commits itself                                    |
| [ai-commit-msg.nvim](https://github.com/aweis89/ai-commit-msg.nvim)                                                 | 12   | Fills the buffer on `git commit -v`; remote providers only                   |
| [generate-commit-message.nvim](https://martin.hjartmyr.se/articles/generate-commit-messages-with-ollama-in-neovim/) | 1    | Ollama; summarises each file's diff, then combines (map-reduce)              |
| [ai_commit](https://github.com/klusekP/ai_commit)                                                                   | 0    | MLX server default (`Qwen2.5-Coder-14B-Instruct-4bit`), Ollama; fixed prompt |

None reads the repo's rules or checks its output. Our command already does more (scope stats, recent subjects, formatter,
local-first chain).

#### Small fine-tuned models

All are Qwen2.5 fine-tunes, trained on generic data (CommitBench, CommitPackFT, synthetic), so they learn **one**
Conventional Commits style, not the repo's:

- [KarRak007/qwen2.5-3b-git-ai-commit](https://huggingface.co/KarRak007/qwen2.5-3b-git-ai-commit): LoRA on
  `mlx-community/Qwen2.5-3B-Instruct-4bit`, **runs on MLX**, aimed at `prepare-commit-msg`.
- [LucasBRT/smart-commit 0.5b](https://huggingface.co/LucasBRT/smart-commit-0.5b-v0.1) /
  [1.5b](https://huggingface.co/LucasBRT/smart-commit-1.5b-v0.1): GGUF Q4_K_M, "in the repository's style"; own eval
  shows type match 0.17 → 0.64 (0.5B) over the base model.
- [vennyvirtuoso/commitcraft-0.5b](https://huggingface.co/vennyvirtuoso/commitcraft-0.5b): claims 100% Conventional
  Commits compliance, 62.5% type accuracy, ~146 ms.
- [CyrusCheungkf/git-commit-3B](https://huggingface.co/CyrusCheungkf/git-commit-3B) (CommitBench, qwen-research licence),
  [SaeedBasheir/…-1.5B-Commit-Generator](https://huggingface.co/SaeedBasheir/Qwen2.5-Coder-1.5B-Commit-Generator)
  (ticket ID + diff).

All are single-author, early (v0.1), and report their own numbers.

#### Research

- **Exemplars matter most.** In-context learning with good exemplars beats earlier trained models, and *choosing*
  exemplars by retrieval beats fixed ones: ERICommiter
  ([arXiv 2502.18904](https://arxiv.org/abs/2502.18904)), CoRaCMG, and the earlier RACE
  ([EMNLP 2022](https://aclanthology.org/2022.emnlp-main.372/)), which retrieves a similar past commit as the exemplar.
- **Repo history** improves style match ("history-aware commit message completion", ASE 2023).
- Tools pick exemplars as the **last N** commits (ghostcommit, HagiCode, Tavernari's script); only GAI retrieves by diff
  similarity (FAISS). None found uses **commits that touched the same files** (`git log -- <paths>`), a cheap stand-in
  for retrieval without embeddings.

### Prototype/Testing Notes

Not started. Nothing above is installed on this machine (`command -v` found none of them).

### External Resources

- [OpenCommit README: `@commitlint` module](https://github.com/di-sukharev/opencommit)
- [cz-git: AI options and commitlint integration](https://cz-git.qbb.sh/config/engineer.html)
- [ElsiKora plugin: validation retries](https://github.com/ElsiKora/Commitizen-Plugin-Commitlint-AI)
- [RACE (arXiv 2203.02700)](https://arxiv.org/abs/2203.02700) ·
  [ICL commit message study (arXiv 2502.18904)](https://arxiv.org/abs/2502.18904)

## Decision

### Recommendation

**Keep `:GenerateGitCommit` and its provider chain; borrow four techniques.** No tool meets all four requirements:

| Requirement           | Best existing                             | Gap                                                                     |
| --------------------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| Any repo's rules      | OpenCommit `@commitlint`, cz-git          | commitlint only; nothing for cog, gitmoji, ticket prefixes or no config |
| Local first (MLX, fm) | ai_commit (MLX), lumen/aicommits (Ollama) | none tries MLX → fm → remote                                            |
| Edit, don't commit    | lumen `draft`, ai-commit-msg.nvim         | —                                                                       |
| Checked               | ElsiKora (commitlint + retries)           | commitlint only, interactive                                            |

Techniques to adopt, each from a tool or paper above:

1. **Rules from the repo's linter** (OpenCommit, cz-git): `commitlint --print-config json` when installed, else parse
   `.quick-commitlint.json`, `.commitlintrc.{json,yaml}`, `cog.toml`, `commit.template`.
2. **Shape and style from history** (ghostcommit, ASE 2023): detect Conventional Commits, gitmoji, ticket prefix or plain
   from the last ~300 subjects; the current code already counts scopes.
3. **Exemplars from the same files** (RACE/ERICommiter, without embeddings): `git log -n 5 --format=%B -- <staged paths>`,
   added to the recent subjects.
4. **Check and retry** (ElsiKora), generalised past commitlint: `git hook run commit-msg -- <tmpfile>` runs whatever the
   repo installed (hk, husky, lefthook, pre-commit, gitlint, cog); on failure, feed the output back once.

### Rationale

- Swapping in a CLI loses the MLX → fm chain (they speak Ollama or OpenAI-compatible APIs; `mlx_lm.server` and Apfel
  could bridge that, but at the cost of a background server) and still covers commitlint at most.
- OpenCommit's `@commitlint` module is the closest fit, but it needs Node, has no print-only mode outside the library, and
  the library ignores that module.
- Fine-tuned models learn a generic style; they may fight a repo's own shape. Worth measuring as the `mlx` step, not
  adopting blind.

### Implementation Notes

- The hook check runs repo scripts: decide default-on vs. trusted repos only (OpenCommit gives the same warning for
  `@commitlint`).
- Hooks may rewrite the message (Change-Id, ticket prefix): keep the rewritten text.
- Keep the formatter, split into generic steps (fences, trim, wrap) and Conventional Commits steps (scope, type aliases,
  header cut) that run only for that shape.

### Follow-up Actions

- [ ] PoC harness: regenerate the last 50 commits of this repo and two others with a different shape; score hook pass
      rate and type match for: current command, + techniques 1–4, OpenCommit `@commitlint` on Ollama, and
      `KarRak007/qwen2.5-3b-git-ai-commit` on MLX
- [x] Fix the drift now: body limit 72, drop the `git` type
- [x] Technique 3 first: the prompt gives the subjects of the last commits to the changed files (a new file takes its
      closest folder with history); the formatter no longer swaps the scope by folder name. A new
      `config/kodexb/sources/mlx.yml` went from `docs(nvim): …` to `chore(kb): Add MLX and mlx-serve bookmarks`
- [ ] Write the design spec (`docs/superpowers/specs/2026-12-23-generic-commit-message-design.md`)
- [ ] Add a TODO.yaml task for the implementation

## Status History

| Date       | Status        | Notes                                                                       |
| ---------- | ------------- | --------------------------------------------------------------------------- |
| 2026-12-23 | 🔴 Not Started | Spike created and scoped                                                    |
| 2026-12-23 | 🟡 In Progress | Survey done; recommendation: keep own command, adopt 4 techniques; PoC open |

---

*Last updated: 2026-12-23 by Claude*
