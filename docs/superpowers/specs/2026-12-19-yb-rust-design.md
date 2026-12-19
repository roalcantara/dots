# `yb` in Rust: the fn layer without a shell, a `jq` or `usage`

Date: 2026-12-19 · Repository: `roalcantara/yb` (new, `~/Work/yb`) · Cutover: a dots branch · Size: a project

## Intent

`yb` ([`config/bin/yb`](../../../config/bin/yb), ~860 lines of zsh) is what every fn key and every yabai signal runs
([TILING.md](../../TILING.md)). Rewrite it as one native Rust binary with the same command line, files and behaviour,
so that:

1. **Keys feel instant.** Today a key costs 30–150 ms, almost all of it starting processes (zsh, `usage`, one
   `yabai -m` and one `jq` per query, `date`, `stat`).
2. **Nothing outside the binary can change its behaviour.** On 2026-12-18 a Homebrew upgrade of `usage` (7.6.1) left
   `usage` as yabai's parent process, macOS refused yabai's Accessibility grant, and tiling silently stopped. `yb`'s
   dependencies become crates pinned in `Cargo.lock`, updated only on purpose.

Out of scope: changing what any key does, the other 16 `usage` scripts in `config/bin` (a separate "R1" runner may
cover them), and the window manager itself (a spike of yabai without the scripting addition is planned; see Risks).

## Baseline (measured 2026-12-19, macOS 27.3, yabai fork live, mean of 20 runs)

| Call | Today |
| --- | --- |
| `yb border` (yabai runs it on 3 signals per focus change) | 50.4 ms |
| `yb event window_focused` (trace signal) | 27.5 ms |
| One-call keys (`focus`, `float`, `balance`…), incl. the closing trace | ~30–35 ms |
| `yb move N` (fn + ⇧ 1…0): ~10 yabai calls, ~6 `jq` | ~100–150 ms plus the wait for the window to land |
| Building blocks: `yabai -m query` 6–8 ms · `jq` ~7 ms · zsh start ~5 ms · `usage` ~3–5 ms · `osascript` ~32 ms | |

## Design

### Repository and delivery

- A new repository `roalcantara/yb` (`~/Work/yb`), modelled on **xcheck** (`~/Work/xcheck`, `roalcantara/xcheck`):
  the owner's Rust CLI that already ships through the Brewfile. Take from it:
  - the workspace shape: a pure library crate (`crates/yb-core`: yabai messages and replies, the colour and
    placement rules, trace formats; no I/O) and a binary crate (`crates/yb`: `cli.rs`, `commands/<group>.rs`, the
    transports);
  - `Cargo.toml`'s workspace lints (`unsafe_code = "forbid"`, clippy `pedantic`, `unwrap_used`/`expect_used`,
    `print_stdout`/`print_stderr` warnings) and its release profile (`lto = "fat"`, `codegen-units = 1`,
    `panic = "abort"`, `strip`);
  - `rust-toolchain.toml` as the one Rust pin, `mise.toml` + `mise.lock` for tools, `hk.pkl`, `deny.toml`,
    `rustfmt.toml`, `clippy.toml`, `AGENTS.md`/`CLAUDE.md`, `docs/adr/`, tracked `docs/superpowers/`;
  - CI (`.github/workflows/ci.yml`: full checks, macOS checks, MSRV, install from source, build and try each
    archive, a `ready` gate) and the release flow of its ADR 0001, as `/setup:ci-cd-rust` generates them.

  Leave out what `yb` does not need: the code-graph tools (`tools/graph`, `graphify-out`), `DESIGN.md`/brand assets,
  JSON Schema docs. `yb` is macOS-only: the Linux job builds and runs `yb-core`'s tests; everything else runs on the
  macOS job.
- dots installs it from the Brewfile the same way: `cargo "yb", source: "https://github.com/roalcantara/yb?tag=vX.Y.Z"`.
- The binary must answer at `~/.local/bin/yb`, the path Karabiner (`config/karabiner/src/build.ts`) and
  `config/yabai/yabairc` call. How it gets there (link from `~/.cargo/bin`, or bootstrap) is decided in the plan.

### The command line: unchanged

Every command, argument, choice, default and flag of the `#USAGE` block in `config/bin/yb` keeps its spelling and
meaning (36 commands: `space`, `move [--stay]`, `focus`, `swap`, `send-display`, `screen`, `border`, `split`, `arrange`,
`layout`, `float`, `pin`, `zoom`, `scratchpad [--send]`, `resize`, `balance`, `rotate`, `close`, `app`,
`browser [--window]`, `term`, `quick`, `nvim`, `system`, `hotkeys`, `notes`,
`tui <name> --command … [--width 875] [--height 600] [--pause]`, `log [-f]`, `event`, `bar [--svg]`, `spaces`, `sa`,
`update`, `use <bin>`, `run`, `load-sa`). Parsing uses **`usage-rs`** with `#[derive(Cli)]`, as xcheck's
`crates/xc/src/cli.rs` does: the same spec model as today's `#USAGE` block, a `yb.usage.kdl` and `docs/usage.md`
generated from it, and the library pinned in `Cargo.lock`, so a Homebrew update of the `usage` CLI cannot change
`yb`. Invalid input exits non-zero before any yabai call, as `usage` does today.

`yb completion zsh` (usage-rs's built-in `completion`, as `xc completion`) prints the zsh completion; dots commits it
as `config/zsh/opt/completions/_yb`, and `mise run zsh:completions:usage` stops generating `_yb`. Completing a word
must not need the `usage` CLI.

### Talking to yabai

A `Yabai` trait with two transports, choosing the same message (the argument list after `-m`) either way:

- **Socket (default):** the client protocol yabai's own `yabai -m` uses, on `/tmp/yabai_$USER.socket`. Read the
  protocol from the source of the yabai build in use (`client_send_message` / the message format in `src/yabai.c` and
  `src/message.c` of AhsanFazal/yabai `ad8d5ad`, and asmvik/yabai upstream). Do not guess it.
- **Process:** spawn `<bin> -m <args…>`. Used when `DOTS_YABAI` is set (the test stub) and as the fallback when the
  socket cannot be reached.

The binary is the one today's `yb` picks: `DOTS_YABAI`, else the path in `~/.local/state/dots/yabai-bin`, else
`/opt/homebrew/bin/yabai`.

JSON is parsed in-process (`serde_json`): no `jq`.

### Everything else: same files, same environment

- **Files:** `~/.local/state/dots/yb.log` (failures, `YYYY-MM-DD HH:MM:SS yb <args>: <message>`),
  `tiling.log` (the trace, kept under ~512 KB as today), `border`, `yabai-bin`, `yabai-sudoers.sha256`,
  `yb-spaces.lock`. Same paths, same line formats.
- **Environment it honours:** `DOTS_YABAI`, `DOTS_SUDO`, `DOTS_VISUDO`, `DOTS_SUDOERS`, `DOTS_CSRUTIL`, `DOTS_NVRAM`,
  `DOTS_BORDERS`, `DOTS_RESVG`, `DOTS_BROWSER_ID`, `DOTS_DISPLAYS_JSON`, `DOTS_SPACES_WAIT`, `YB_KEY`,
  `YB_TRACE_WHERE`, `YB_WAIT_STEPS`, `YB_TUI_SETTLE`, `YB_TUI_LAUNCH_WAIT`, `YABAI_WINDOW_ID`; and it sets `YB_TUI`
  for the TUI's shell, as today.
- **External programs** (`osascript`, `open`, `sudo`, `visudo`, `csrutil`, `nvram`, `resvg`, `borders`, `pgrep`)
  are resolved through `PATH` or their `DOTS_*` override, never by absolute path, so the tests can stub them.
- **Time, file size, directories:** in-process (`time`/`jiff`, `std::fs`): no `date`, `stat`, `mkdir` processes.

### Module shape (a suggestion, not a contract)

`yb-core`: messages, reply parsing, colour and placement rules, trace line formats (unit-tested, no I/O).
`yb`: `cli` (usage-rs) · `yabai` (trait, socket, process) · `commands/` (one module per group: spaces, windows,
layout, apps, tui, bar, sa) · `trace` (yb.log, tiling.log) · `border`.

## Acceptance criteria

The work is done when all of these hold. Each names how it is checked.

### Behaviour

1. **The existing suite passes unchanged.** From dots: `XC_YB=<path to the Rust yb> bun test
   test/integration/bin/yb.spec.ts` passes every test (110 on 2026-12-19, plus any added on `main` since), with the
   spec file unmodified. A test that asserts wording only `usage` produced is listed in the pull request and changed
   only with the owner's approval.
2. **Same yabai messages.** For every command, the argument lists sent to yabai equal today's (the suite's stub
   records them); the socket transport sends the same lists (a unit test with a fake socket server proves it).
3. **Invalid input:** every out-of-range choice, unknown command and missing required argument exits non-zero and
   sends nothing to yabai (covered by the suite's "rejects …" tests, plus one Rust test per argument kind).
4. **Failures are logged as today:** a failing yabai message appends `… yb <args>: yabai -m <message> exited <rc>`
   to `yb.log` and exits with that code; the suite's "failures" and "yb tracing" groups pass.
5. **No runtime dependency outside the binary for window commands:** with `PATH=/usr/bin:/bin` (no `jq`, `usage`,
   zsh in Homebrew), `yb focus west`, `yb move 3`, `yb border` and `yb event window_focused` work against live yabai.
6. **Socket fallback:** with the socket missing, commands fall back to spawning yabai and still succeed (Rust test).

### Speed (live yabai, macOS 27.3, `hyperfine --warmup 5 --runs 50`, reported in the pull request next to the baseline)

7. `yb border` ≤ 8 ms mean (baseline 50.4 ms).
8. `yb event window_focused` ≤ 6 ms mean (baseline 27.5 ms).
9. `yb float` twice in a row (a pair that leaves the window as it was) ≤ 10 ms mean per call.
10. `yb move N --stay` between two spaces on the same screen ≤ 35 ms mean, not counting `YB_WAIT_STEPS` polling.
11. A benchmark task in the new repository (`mise run bench`) reproduces 7–10.

If the phase-0 spike (below) finds a socket query slower than 4 ms, stop and revise 7–10 with the owner before
porting.

### Quality

12. The repository follows xcheck's layout and gates: workspace lints as in xcheck's `Cargo.toml`,
    `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`, `cargo test` (or nextest) and `cargo deny`
    pass in CI; release archives are built and run on each pull request (the `/setup:ci-cd-rust` pipeline).
13. `yb completion zsh` works with no `usage` CLI on `PATH`, and its output completes every command and choice
    of the spec (a test compares the completion's candidates with `yb.usage.kdl`).
14. No `unwrap`/`expect` on I/O or yabai replies in non-test code: every failure becomes a `yb.log` line and an exit
    code.

### Cutover in dots (a separate branch, after 1–14)

15. The Brewfile installs the tagged release; `~/.local/bin/yb` resolves to it; Karabiner and yabairc need no change.
16. `config/bin/yb` is removed, `config/zsh/opt/completions/_yb` comes from `yb completion zsh`, `config/bin/README.md`
    and `docs/TILING.md` describe the new `yb`, and `test/integration/bin/yb.spec.ts` runs against the installed
    binary by default.
17. dots' quality gate passes: `mise run test:specs`, `hk check --all`, `mise doctor project`.
18. Rollback is one documented step: relink `~/.local/bin/yb` to the zsh script (kept in git history), written in
    `docs/TILING.md`.

## Phases

0. **Spike (go/no-go):** a ~30-line Rust client that sends `query --windows --window` over the socket; time it with
   `hyperfine` against `yabai -m query --windows --window` (6–8 ms today). Go if the socket is ≤ 4 ms.
1. Repository from xcheck's skeleton and `/setup:ci-cd-rust`; `cli` (usage-rs) with every command parsed; `yabai`
   trait with both transports.
2. Port by test group, running the dots suite with `XC_YB` after each: spaces → windows → layout → apps/browser/term →
   tui → bar → sa/use/run/load-sa → tracing/border/move.
3. Benchmarks (7–11), then the cutover branch in dots (15–18).

## Coordination with work in progress

- **Quick wins in zsh `yb` (this session, 2026-12-19):** a lighter closing trace and fewer `yb border` runs change
  `config/bin/yb` and may add or change tests in `yb.spec.ts`. The Rust port follows whatever `main` holds: the
  suite is the contract, so re-run criterion 1 against the latest `main` before the cutover.
- **The yabai agent fix** (branch `fix/yabai-agent-responsible-process`): the LaunchAgent now execs yabai from
  `/bin/sh`, not `yb run`. `yb run` keeps working, but nothing should start yabai through it under launchd again.

## Risks

| Risk | Mitigation |
| --- | --- |
| The socket protocol differs between yabai builds | Read it from the source of the build in use; the process transport is the fallback; criterion 6 |
| Most time is yabai itself, not process starts | Phase 0 measures it before any porting |
| The window manager changes (yabai without the scripting addition, or Amethyst) | The port keeps yabai behind the `Yabai` trait; the spike's outcome may drop `sa`/`load-sa`/`spaces` features, which the suite will show |
| Behaviour drift during the port | The unchanged dots suite (criterion 1) is the contract |
| `osascript` keys stay slow (~32 ms each) | Accepted: out of scope; a later change could use Apple Events natively |
