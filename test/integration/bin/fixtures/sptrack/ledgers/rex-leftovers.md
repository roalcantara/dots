# SDD ledger — plan: docs/superpowers/plans/2026-12-04-rex-leftovers.md

Ruling: work in the main checkout on branch fix/rex-leftovers, not a worktree — ~/.local/bin/yb and the doctor checks run from this checkout, so the manual checks (Task 3 Step 5, Task 4) need the change here — cost if wrong: branch work is visible live in the owner's shell until merged.
Pre-flight: Task 1 produces launchd_leftovers/launchd_is_macos; Task 2 consumes the same names — consistent. Tasks 3–4 share nothing.
Task 1: Ruling: the check script does not extend bootstrap_step (no profile gate; macOS gate instead) and the spec writes the bootstrap_step template into its temp config only because other repo tasks need it to load — cost if wrong: none at runtime. Ruling: 'fails without listing' asserts no 'leftover LaunchAgent: dev.mise.ghostty' line rather than no mention at all — the error names the status command, not plists — cost if wrong: none.
Task 1: complete (commits 1117430..5fc6c66, tests: bun test test/integration/bootstrap/launchd-leftovers.spec.ts → Ran 6 tests across 1 file. [298.00ms])
Task 2: Ruling: added a 'does not apply off macOS' prune test (Global Constraints require it; brief listed none) — cost if wrong: none. docs/BOOTSTRAP.md already named --dry-run in Task 1, so no doc change here.
Task 2: complete (commits 5fc6c66..e3b4f8c, tests: bun test test/integration/bootstrap/launchd-leftovers.spec.ts → Ran 12 tests across 1 file. [724.00ms])
Task 3: Ruling: Step 5 (manual fn+return on space 6) handed to the owner — needs a physical keypress on their desktop — cost if wrong: the rule may not fire for Ghostty's AppleScript window; the fallback still moves it. Note: yb nvim shares ghostty_window, so it gets the rule too (intended).
Task 3: complete (commits e3b4f8c..0da19c2, tests: bun test test/integration/bin/yb.spec.ts → Ran 99 tests across 1 file. [13.63s])
Task 4: Step 1 done (removed dev.mise.rex; doctor all PASS). Step 4 done: deleted local feat/rex-default-terminal (tip da0955cb37fcc09988695ebe4121401f45468190). Steps 2–3 await the owner's logout. Finding: NSQuitAlwaysKeepsWindows=1 and Ghostty window-save-state=default → Ghostty restores its last window on launch; likely fix window-save-state = never, pending confirmation.
Task 5: complete (mise run test:specs → rc 0, all domains 0 fail; hk check --all → 0; mise doctor project → all PASS)
Final review: fresh reviewer (opus)
Final: fixed empty status treated as 'no agents configured' (would trash every agent; latent from a non-repo cwd) — 'removes nothing when status lists no agents' RED→GREEN; status call pinned to the repo with -C; suite test:specs green
Final: minor (deferred): a yb-term one-shot rule that never fired can send the next unrelated Ghostty window (Cmd+N) to the old display — fix: remove label yb-term after follow_new_window
Final: minor (deferred): yb nvim with Ghostty not running — the default window consumes the rule; the fallback still moves the nvim window
Final: minor (deferred): prune hides every bootout failure, so a loaded agent that fails to unload is trashed but keeps running until logout
