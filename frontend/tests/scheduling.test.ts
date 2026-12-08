/**
 * Planification des créneaux : mêmes cas que backend/core/tests_creneaux_avis.py (SchedulingTests).
 *   node --test tests/
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conflict, freeSlots, suggest, toMin, type Interval } from '../src/app/shared/scheduling.ts';

test('06:00 – 07:00 occupé et 15 min de battement : 07:15 – 08:15, puis 08:30 – 09:30', () => {
  assert.deepEqual(freeSlots([['06:00', '07:00']], { start: '06:00' }).slice(0, 2), [['07:15', '08:15'], ['08:30', '09:30']]);
});

test('aucun chevauchement, battement respecté, fin de journée', () => {
  const busy: Interval[] = [['09:00', '10:00'], ['09:30', '11:00'], ['15:30', '16:00']];
  const slots = freeSlots(busy);
  assert.deepEqual(slots[0], ['07:00', '08:00']);
  for (const [a, b] of slots) {
    assert.ok(b <= '17:00');
    assert.equal(conflict(busy, a, 60), null);
  }
  for (let i = 1; i < slots.length; i++) assert.ok(toMin(slots[i][0]) - toMin(slots[i - 1][1]) >= 15);
  assert.ok(!slots.some(([a]) => a === '08:15'));
  assert.ok(slots.some(([a, b]) => a === '11:15' && b === '12:15'));
  assert.ok(!slots.some(([a]) => a >= '15:00'));
});

test('journée pleine, heure actuelle arrondie au quart d’heure', () => {
  assert.deepEqual(freeSlots([['06:00', '18:00']]), []);
  assert.deepEqual(freeSlots([], { notBefore: '10:07' })[0], ['10:15', '11:15']);
  assert.deepEqual(freeSlots([], { notBefore: '16:20' }), []);
});

test('règles de conflit', () => {
  const busy: Interval[] = [['07:00', '08:00']];
  assert.notEqual(conflict(busy, '08:00', 60), null);
  assert.notEqual(conflict(busy, '06:00', 60), null);
  assert.equal(conflict(busy, '08:15', 60), null);
  assert.equal(conflict(busy, '05:45', 60), null);
});

test('jamais le dimanche, jamais dans le passé', () => {
  const found = suggest(() => [], '2026-12-06', ['2026-12-06', '08:00'], { count: 3 });
  assert.deepEqual(found[0], ['2026-12-07', '07:00', '08:00']);
  assert.ok(found.every(([d]) => new Date(d + 'T12:00:00').getDay() !== 0));
  assert.equal(suggest(() => [], '2026-12-07', ['2026-12-07', '16:30'], { count: 1 })[0][0], '2026-12-08');
});
