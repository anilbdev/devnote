import type { Operation } from "../src/operations";

const SEND_DELAY_MS = 250;

type Pending = { target: string; make: () => Operation | undefined };

/**
 * Holds typing and drawing for a moment, so that a burst of changes becomes
 * one edit to the file and one undo step.
 */
export class Outbox {
  private pending: Pending | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly post: (operations: Operation[]) => void) {}

  /** Replaces the waiting change to the same target. `make` runs when it is sent. */
  queue(target: string, make: Pending["make"]) {
    if (this.pending && this.pending.target !== target) this.sendPending();
    this.pending = { target, make };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sendPending(), SEND_DELAY_MS);
  }

  /** Sends a change at once, after any that is waiting. */
  send(operation: Operation) {
    this.post([...this.take(), operation]);
  }

  sendPending() {
    const operations = this.take();
    if (operations.length > 0) this.post(operations);
  }

  /** Hands over the waiting change instead of sending it. */
  take(): Operation[] {
    const operation = this.pending?.make();
    this.clear();
    return operation ? [operation] : [];
  }

  clear() {
    clearTimeout(this.timer);
    this.pending = undefined;
  }
}
