// Runs a command in a PTY through `script`, which takes its arguments differently on each platform: BSD (macOS) runs
// `script -q /dev/null cmd args…`; util-linux (Linux) takes one command string for its shell (`-c`) and exits with
// the command's status only under `-e`. Each word is single-quoted, so the shell `script` starts expands nothing.
const shellQuote = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

export const inPty = (argv: string[]): string[] =>
  process.platform === "linux"
    ? ["script", "-qec", argv.map(shellQuote).join(" "), "/dev/null"]
    : ["script", "-q", "/dev/null", ...argv];
