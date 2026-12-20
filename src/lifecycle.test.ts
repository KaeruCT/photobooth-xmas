import { expect, it } from 'vitest';
import { FrameGate, Generation } from './lifecycle';
it('invalidates old startup and capture work on cancellation', () => {
  const generation = new Generation();
  const first = generation.next();
  expect(generation.current(first)).toBe(true);
  const retry = generation.next();
  expect(generation.current(first)).toBe(false);
  expect(generation.current(retry)).toBe(true);
});
it('processes distinct frames at no more than 30fps', () => {
  const gate = new FrameGate();
  expect(gate.accept(0, 0)).toBe(true);
  expect(gate.accept(0, 40)).toBe(false);
  expect(gate.accept(1, 20)).toBe(false);
  expect(gate.accept(1, 40)).toBe(true);
});
