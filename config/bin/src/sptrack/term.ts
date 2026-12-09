// Ordered terminal output queue with EIO/EPIPE protection and timeout-scoped reply waiters.

import type { Token } from "./input";

export type Output = {
  send(s: string): void;
};

export type Replies = {
  feed(token: Token): void;
  wait(kinds: Token["kind"][], ms: number): Promise<Token | undefined>;
};

function isClosedError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const record = err as { code?: unknown; errno?: unknown };
  return (
    record.code === "EIO" ||
    record.code === "EPIPE" ||
    record.errno === "EIO" ||
    record.errno === "EPIPE"
  );
}

/** Queues terminal writes in FIFO order; EIO or EPIPE calls `onClosed` once and drops later sends. */
export function createOutput(write: (s: string) => void, onClosed: () => void): Output {
  let closed = false;
  let writing = false;
  const queue: string[] = [];

  function drain(): void {
    if (writing || closed) return;
    writing = true;
    try {
      while (!closed && queue.length > 0) {
        const next = queue.shift();
        if (next === undefined) continue;
        try {
          write(next);
        } catch (err) {
          if (isClosedError(err)) {
            closed = true;
            queue.length = 0;
            onClosed();
            return;
          }
          queue.length = 0;
          throw err;
        }
      }
    } finally {
      writing = false;
    }
  }

  return {
    send(s: string): void {
      if (closed) return;
      queue.push(s);
      drain();
    },
  };
}

type Waiter = {
  kinds: Set<Token["kind"]>;
  resolve: (token: Token | undefined) => void;
  timer: ReturnType<typeof setTimeout>;
};

/** Dispatches incoming terminal tokens to active waiters; tokens with no waiter are dropped immediately. */
export function createReplies(): Replies {
  const waiters: Waiter[] = [];

  return {
    feed(token: Token): void {
      const idx = waiters.findIndex((w) => w.kinds.has(token.kind));
      if (idx === -1) return;
      const waiter = waiters.splice(idx, 1)[0];
      if (waiter === undefined) return;
      clearTimeout(waiter.timer);
      waiter.resolve(token);
    },

    wait(kinds: Token["kind"][], ms: number): Promise<Token | undefined> {
      return new Promise((resolve) => {
        const waiter: Waiter = {
          kinds: new Set(kinds),
          resolve,
          timer: setTimeout(() => {
            const idx = waiters.indexOf(waiter);
            if (idx !== -1) waiters.splice(idx, 1);
            resolve(undefined);
          }, Math.max(0, ms)),
        };
        waiters.push(waiter);
      });
    },
  };
}
