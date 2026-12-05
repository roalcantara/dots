// Semantic colour slots. Defaults are Tokyo Night Storm, the shell theme in config/dots/theme/env.zsh.

export type Slot = "bg" | "fg" | "muted" | "accent" | "done" | "active" | "waiting" | "error" | "key" | "heading";

export type Paint = (slot: Slot, text: string, bold?: boolean) => string;

/** One table: change a colour here and the whole column follows. */
const COLORS: Record<Slot, string> = {
  bg: "#1F2335",
  fg: "#C0CAF5",
  muted: "#565F89",
  accent: "#7DCFFF",
  done: "#9ECE6A",
  active: "#7AA2F7",
  waiting: "#E0AF68",
  error: "#F7768E",
  key: "#FF9E64",
  heading: "#7AA2F7",
};

/** `NO_COLOR` is read by presence of a non-empty value, as no-color.org says. */
export function colorEnabled(env: Record<string, string | undefined>): boolean {
  return (env.NO_COLOR ?? "") === "";
}

function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 0xff};${(n >> 8) & 0xff};${n & 0xff}`;
}

const BG = rgb(COLORS.bg);

export function theme(color: boolean): Paint {
  if (!color) {
    // no colour and no background; bold survives so headings still stand apart
    return (_slot, text, bold) => (bold && text !== "" ? `\x1b[1m${text}\x1b[0m` : text);
  }
  return (slot, text, bold) => {
    if (text === "") return "";
    const style = [`48;2;${BG}`, `38;2;${rgb(COLORS[slot])}`];
    if (bold) style.push("1");
    return `\x1b[${style.join(";")}m${text}\x1b[0m`;
  };
}
