export const HAFALAN_JOURNEY_STAGES = Object.freeze([
  { key: 'doa_harian', label: 'Doa Harian', category: 'Doa' },
  { key: 'bacaan_sholat', label: 'Bacaan Sholat', category: 'Sholat' },
  { key: 'surat_pendek', label: 'Surat Pendek', category: 'Surat' },
  { key: 'gharib', label: 'Hafalan Gharib' },
  { key: 'tajwid', label: 'Hafalan Tajwid' },
  { key: 'finishing', label: 'Finishing' },
]);

export const HAFALAN_STRENGTH_OPTIONS = Object.freeze([
  { key: 'sangat_kuat', label: 'Sangat kuat' },
  { key: 'kuat', label: 'Kuat' },
  { key: 'perlu_diperbaiki', label: 'Perlu diperbaiki' },
]);

const isAchieved = (row) => Number(row?.score) === 4 || row?.status === 'lulus';

const countCategory = (category, items, progressRows) => {
  if (!category) return { done: 0, total: 0 };
  const stageItems = items.filter((item) => item.category === category);
  const achievedIds = new Set();
  const achievedNames = new Set();
  progressRows.filter(isAchieved).forEach((row) => {
    if (row.item_id) achievedIds.add(row.item_id);
    else if (row.category === category) achievedNames.add(row.item_name);
  });
  const done = stageItems.filter((item) => achievedIds.has(item.id) || achievedNames.has(item.item_name)).length;
  return { done, total: stageItems.length };
};

// Keputusan guru (is_completed) selalu menang; bila belum ada, tahap dianggap selesai
// ketika seluruh materinya sudah tercapai.
export const buildHafalanJourney = ({ items = [], progressRows = [], journeyRows = [] } = {}) => {
  const rowByStage = new Map(journeyRows.map((row) => [row.stage_key, row]));

  const stages = HAFALAN_JOURNEY_STAGES.map((stage) => {
    const { done, total } = countCategory(stage.category, items, progressRows);
    const row = rowByStage.get(stage.key);
    const completed = row?.is_completed ?? (total > 0 && done === total);
    return {
      ...stage,
      done,
      total,
      completed,
      completedAt: completed ? row?.completed_at || null : null,
      strength: row?.strength || null,
      ratio: completed ? 1 : (total ? done / total : 0),
    };
  });

  const currentIndex = stages.findIndex((stage) => !stage.completed);
  return {
    stages: stages.map((stage, index) => ({
      ...stage,
      state: stage.completed ? 'done' : (index === currentIndex ? 'current' : 'upcoming'),
    })),
    completedCount: stages.filter((stage) => stage.completed).length,
    currentStage: currentIndex === -1 ? null : stages[currentIndex],
  };
};
