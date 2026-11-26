import type { Clock } from "../../src/core/clock.js";

export class FakeClock implements Clock {
  private current: Date;

  constructor(start = new Date("2026-11-26T10:00:00.000Z")) {
    this.current = start;
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }

  set(at: Date): void {
    this.current = new Date(at.getTime());
  }
}
