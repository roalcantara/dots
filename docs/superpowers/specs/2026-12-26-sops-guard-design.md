# SOPS guard replaces the git wrapper rule (design)

## Intent

`AGENTS.md` tells every agent to run git as `git -c filter.sops.clean=cat -c filter.sops.smudge=cat`. `clean=cat`
turns encryption off: staging a `filter=sops` file through the wrapper commits the plaintext secret (verified in a
scratch repo, TODO `#B4Rz`, note `LWuc`), which the next hard rule forbids. The real filters work wherever the age key
is (`~/.config/sops/age/keys.txt`). The wrapper's original reason is unknown (added in `2eadf173`); the owner chose to
proceed without it.

## Goals

- Plain `git` everywhere; the SOPS filters encrypt on commit.
- A pre-commit guard that rejects any staged `filter=sops` file whose staged blob is not SOPS-encrypted, so no path
  (a habit, a copied `clean=cat` command, a sandbox without the key) can commit a plaintext secret.
- A short replacement rule in `AGENTS.md`.

## Non-goals

- Changing the filters (`script/clean.sops.sh`, `script/smudge.sops.sh`) or `.gitattributes`.
- The deliberate `clean=cat` uses that never commit (specs, `config/sops/tasks.toml`): they stay.
- Whether `config/ssh/keys/*` still belongs in the repo now that the history tracks `~/.ssh`.

## Approaches

1. **Guard plus a short rule (picked).** hk pre-commit step using `sops filestatus`; the rule says plain git.
2. Delete the rule only: smallest, but nothing stops a plaintext commit. Rejected.
3. A lighter wrapper (`smudge=cat` only): writes ciphertext to the working tree and the next commit encrypts it twice.
   Rejected.

## Design

- **Script** `script/sops-guard.sh` (next to the filter scripts): for each path given (or, with none, every staged
  path), keep those whose `git check-attr filter` is `sops`; write the staged blob (`git show :<path>`) to a temp file;
  run `sops filestatus` on a temp copy that keeps the file name (sops picks the format from the extension, as the clean
  filter does) and require `"encrypted":true`. Any other result (false, a parse error
  such as plaintext) prints `sops-guard: <path> is staged unencrypted; stage it with plain git (the sops filter) and
  the age key` and exits non-zero after checking every path. Deleted paths are skipped. A forced `--input-type json` would reject a correctly
  encrypted `*.env` or `*.yaml` (final review, 2026-12-26).
- **hk step** `["sops-guard"]` in `stagingLinters` (pre-commit, `check`, `fix`), no glob (attributes cannot be a glob),
  `check = "script/sops-guard.sh {{files}}"`, read-only (no fix).
- **Spec** (Bun, `test/integration/hooks/`): in a scratch repo with a `filter=sops` attribute: an encrypted blob passes;
  a plaintext blob staged with `clean=cat` fails and names the path; a non-SOPS path is ignored; a deletion passes.
- **`AGENTS.md`** hard rule, replacing the wrapper line: "**SOPS files:** use plain `git`: the `sops` filters
  (`.gitattributes`) encrypt on commit and need the age key (`~/.config/sops/age/keys.txt`). Without the key, do not
  stage those files. Never pass `-c filter.sops.clean=cat` to a commit: the pre-commit `sops-guard` rejects
  plaintext." `docs/CONTRIBUTING.md`, which also teaches the wrapper, moves to plain git; the published blog post
  (`docs/blog/posts/2026-11-17-secrets-sops-age/`) stays as written.
- **TODO:** close `#B4Rz`.

## Left to the builder

The temp-file handling, the spec's scratch-repo setup, and the exact wording of the docs lines, within the above.
