import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttendanceYears } from '../src/lib/attendanceYears.js';

test('keeps last year selectable after the year changes', () => {
  assert.deepEqual(buildAttendanceYears({ earliestDate: '2026-07-13', currentYear: 2027 }), [2027, 2026]);
});

test('lists every year since the first attendance, newest first', () => {
  assert.deepEqual(buildAttendanceYears({ earliestDate: '2025-12-31', currentYear: 2028 }), [2028, 2027, 2026, 2025]);
});

test('shows one year when attendance started this year', () => {
  assert.deepEqual(buildAttendanceYears({ earliestDate: '2027-01-04', currentYear: 2027 }), [2027]);
});

test('still offers last year when the earliest date is missing or invalid', () => {
  for (const earliestDate of [null, undefined, '', 'abc', '2999-01-01']) {
    assert.deepEqual(buildAttendanceYears({ earliestDate, currentYear: 2027 }), [2027, 2026]);
  }
});
