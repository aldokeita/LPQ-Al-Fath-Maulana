import test from 'node:test';
import assert from 'node:assert/strict';
import { HAFALAN_JOURNEY_STAGES, buildHafalanJourney } from '../src/lib/hafalanJourney.js';

const items = [
  { id: 'd1', category: 'Doa', item_name: 'Tahmid' },
  { id: 'd2', category: 'Doa', item_name: 'Tasbih' },
  { id: 's1', category: 'Sholat', item_name: 'Tahmid' },
];
const stage = (journey, key) => journey.stages.find((s) => s.key === key);

test('santri baru mulai dari tahap pertama', () => {
  const journey = buildHafalanJourney({ items });
  assert.deepEqual(journey.stages.map((s) => s.key), HAFALAN_JOURNEY_STAGES.map((s) => s.key));
  assert.equal(journey.completedCount, 0);
  assert.equal(journey.currentStage.key, 'doa_harian');
  assert.equal(stage(journey, 'gharib').state, 'upcoming');
});

test('tahap selesai otomatis hanya bila semua materinya tercapai', () => {
  const partial = buildHafalanJourney({ items, progressRows: [{ item_id: 'd1', score: 4 }, { item_id: 'd2', score: 3 }] });
  assert.equal(stage(partial, 'doa_harian').completed, false);
  assert.equal(stage(partial, 'doa_harian').ratio, 0.5);

  const full = buildHafalanJourney({ items, progressRows: [{ item_id: 'd1', score: 4 }, { item_id: 'd2', score: 4 }] });
  assert.equal(stage(full, 'doa_harian').state, 'done');
  assert.equal(full.currentStage.key, 'bacaan_sholat');
});

test('catatan lama tanpa item_id dicocokkan per kategori', () => {
  const journey = buildHafalanJourney({ items, progressRows: [{ category: 'Doa', item_name: 'Tahmid', status: 'lulus' }] });
  assert.equal(stage(journey, 'doa_harian').done, 1);
  assert.equal(stage(journey, 'bacaan_sholat').done, 0);
});

test('keputusan guru mengalahkan hitungan materi', () => {
  const journey = buildHafalanJourney({
    items,
    progressRows: [{ item_id: 's1', score: 4 }],
    journeyRows: [
      { stage_key: 'doa_harian', is_completed: true, completed_at: '2026-12-01T00:00:00Z', strength: 'kuat' },
      { stage_key: 'bacaan_sholat', is_completed: false, completed_at: null, strength: null },
    ],
  });
  assert.equal(stage(journey, 'doa_harian').completed, true);
  assert.equal(stage(journey, 'doa_harian').strength, 'kuat');
  assert.equal(stage(journey, 'bacaan_sholat').state, 'current');
});

test('tahap tanpa materi tidak pernah selesai otomatis, dan semua tahap bisa tuntas', () => {
  assert.equal(stage(buildHafalanJourney(), 'finishing').completed, false);
  const journey = buildHafalanJourney({
    journeyRows: HAFALAN_JOURNEY_STAGES.map(({ key }) => ({ stage_key: key, is_completed: true })),
  });
  assert.equal(journey.completedCount, 6);
  assert.equal(journey.currentStage, null);
});
