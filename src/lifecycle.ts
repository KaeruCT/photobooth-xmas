/** Invalidates asynchronous work without allowing stale ownership mutations. */
export class Generation {
  private value = 0;
  next() { return ++this.value; }
  current(token: number) { return token === this.value; }
}
export class FrameGate {
  private time = -1;
  private at = -Infinity;
  accept(time: number, now: number) {
    if (time === this.time || now - this.at < 1000 / 30) return false;
    this.time = time; this.at = now;
    return true;
  }
}
