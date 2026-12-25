'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateResult } = require('../server/gameRules');

const win = { completed: true, common: 7, gold: 2, rare: 1,
  gifts_collected: 10, detections: 0, captures: 0, completion_time: 33, score: 330 };
const loss = { completed: false, common: 0, gold: 0, rare: 0,
  gifts_collected: 0, detections: 3, captures: 3, completion_time: 20, score: 0 };
function rejected(body) {
  const result = validateResult(1, body, 40);
  assert.equal(result.ok, false, JSON.stringify(result));
}
test('BUG-03: negative captures rejected', () => rejected({ ...win, captures: -1, score: 350 }));
test('BUG-04: completed must be boolean', () => rejected({ ...win, completed: 'false' }));
test('BUG-05: null and array counters rejected', () => {
  rejected({ ...win, captures: null });
  rejected({ ...win, captures: [] });
});
test('BUG-06: invalid score rejected', () => rejected({ ...win, score: 'abc' }));
test('BUG-07: negative completion time rejected', () => rejected({ ...loss, completion_time: -1 }));
test('Valid victory retains 330 points', () => {
  const r = validateResult(1, win, 40);
  assert.equal(r.ok, true);
  assert.equal(r.data.score, 330);
});
test('Valid defeat retains 0 points', () => {
  const r = validateResult(1, loss, 40);
  assert.equal(r.ok, true);
  assert.equal(r.data.score, 0);
});
