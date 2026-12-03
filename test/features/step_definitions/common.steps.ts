import { Then } from "@cucumber/cucumber";
import type { Actor } from "@cucumber/screenplay";
import assert from "node:assert/strict";
import { LastCommand } from "../support/screenplay/last-command";

Then("{actor} sees the command succeed", (actor: Actor) => {
  assert.equal(actor.ask(LastCommand.exitCode()), 0);
});

Then("{actor} sees {string} in the output", (actor: Actor, text: string) => {
  assert.ok(actor.ask(LastCommand.stdout()).includes(text));
});
