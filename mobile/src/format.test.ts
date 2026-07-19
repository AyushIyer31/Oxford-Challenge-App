/** Unit tests for the display-formatting layer (run: npm test). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
// Explicit .ts extension: Node's built-in type stripping resolves it directly;
// Metro (allowImportingTsExtensions-free) never sees this file.
import { fmtL, fmtMass, fmtPct, fmtRelative, fmtDurationMs, shortHash } from './format.ts';

test('fmtL renders litres and switches to m³ at 10,000', () => {
  assert.equal(fmtL(0), '0 L');
  assert.equal(fmtL(685.4), '685 L');
  assert.equal(fmtL(9_999), '9,999 L');
  assert.equal(fmtL(12_324), '12.3 m³');
  assert.equal(fmtL(null), '—');
});

test('fmtMass renders mg below 1 g and g above', () => {
  assert.equal(fmtMass(718), '718 mg');
  assert.equal(fmtMass(3_600), '3.6 g');
  assert.equal(fmtMass(undefined), '—');
});

test('fmtPct rounds to requested precision', () => {
  assert.equal(fmtPct(99.96), '100%');
  assert.equal(fmtPct(12.345, 1), '12.3%');
  assert.equal(fmtPct(null), '—');
});

test('fmtRelative reads naturally in both directions', () => {
  const now = new Date('2026-06-18T10:00:00Z');
  assert.equal(fmtRelative('2026-06-18T12:05:00Z', now), 'in 2 h 05 m');
  assert.equal(fmtRelative('2026-06-18T09:46:00Z', now), '14 m ago');
  assert.equal(fmtRelative('2026-06-18T10:00:20Z', now), 'now');
});

test('fmtDurationMs switches units at 1 s', () => {
  assert.equal(fmtDurationMs(32), '32 ms');
  assert.equal(fmtDurationMs(1_250), '1.25 s');
});

test('shortHash truncates for ledger chips', () => {
  assert.equal(shortHash('abcdef1234567890'), 'abcdef12…');
});
