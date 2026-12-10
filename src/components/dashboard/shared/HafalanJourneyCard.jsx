import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/components/ui/use-toast';
import WalkingSantri from '@/components/dashboard/shared/WalkingSantri';
import {
  fetchHafalanItems,
  fetchHafalanProgress,
  fetchSantriHafalanJourney,
  getAcademicErrorMessage,
  saveSantriHafalanJourneyStage,
} from '@/lib/academicAdapters';
import { HAFALAN_JOURNEY_STAGES, HAFALAN_STRENGTH_OPTIONS, buildHafalanJourney } from '@/lib/hafalanJourney';
import { isPutri } from '@/lib/santriCards';
import { cn } from '@/lib/utils';
import '@/styles/hafalan-journey.css';

const formatDate = (value) => new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

const describeStage = (stage) => {
  if (stage.state === 'done') return stage.completedAt ? `Selesai ${formatDate(stage.completedAt)}` : 'Selesai';
  if (stage.total > 0 && stage.done > 0) return `${stage.done} dari ${stage.total} materi`;
  return stage.state === 'current' ? 'Sedang ditempuh' : 'Belum ditempuh';
};

const Landscape = () => (
  <svg className="hj-landscape" viewBox="0 0 960 170" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path className="hj-hill-far" d="M0 112 C90 62 170 78 260 104 S430 60 540 88 S730 46 830 78 S930 88 960 70 V170 H0 Z" />
    <path className="hj-hill-near" d="M0 142 C120 104 220 128 330 136 S520 100 640 124 S850 100 960 122 V170 H0 Z" />
  </svg>
);

const JourneyStop = ({ stage, index, putri }) => (
  <li className={cn('hj-stop', `is-${stage.state}`)} aria-current={stage.state === 'current' ? 'step' : undefined}>
    <div className="hj-track" aria-hidden="true">
      <span className="hj-track-fill" style={{ '--hj-ratio': stage.ratio, '--hj-delay': `${index * 110}ms` }} />
    </div>
    <div className="hj-figure">
      <WalkingSantri putri={putri} className="hj-walker" />
    </div>
    <span className="hj-node" aria-hidden="true">
      {stage.completed ? <Check strokeWidth={3.2} /> : index + 1}
    </span>
    <div className="hj-label">
      <p className="hj-label-name">{stage.label}</p>
      <p className="hj-label-meta">{describeStage(stage)}</p>
    </div>
  </li>
);

const AssessmentRow = ({ stage, editable, saving, onToggleComplete, onStrengthChange }) => {
  const titleId = `hj-row-${stage.key}`;
  const canRate = editable && stage.completed;
  return (
    <li className={cn('hj-row', `is-${stage.state}`)} aria-busy={saving}>
      <div className="hj-row-main">
        <span className="hj-row-dot" aria-hidden="true" />
        <div className="min-w-0">
          <p id={titleId} className="hj-row-name">{stage.label}</p>
          <p className="hj-row-meta">
            {stage.total > 0 ? `${stage.done} dari ${stage.total} materi` : 'Dinilai guru'}
          </p>
        </div>
      </div>

      <div className="hj-row-action">
        {editable ? (
          <button
            type="button"
            className="hj-complete"
            aria-pressed={stage.completed}
            aria-label={`${stage.label} selesai`}
            onClick={() => onToggleComplete(stage)}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check strokeWidth={3} aria-hidden="true" />}
            {stage.completed ? 'Selesai' : 'Tandai selesai'}
          </button>
        ) : (
          <span className="hj-row-meta">{stage.completed ? 'Selesai' : 'Belum selesai'}</span>
        )}
      </div>

      <div className="hj-ratings" role="group" aria-labelledby={titleId}>
        {HAFALAN_STRENGTH_OPTIONS.map((option) => {
          const checked = stage.completed && stage.strength === option.key;
          return (
            <label key={option.key} className={cn('hj-rating', `is-${option.key}`, checked && 'is-checked', !canRate && 'is-locked')}>
              <Checkbox
                checked={checked}
                disabled={!canRate}
                onCheckedChange={(next) => onStrengthChange(stage, next ? option.key : null)}
                aria-label={`${stage.label}: ${option.label}`}
                className="hj-checkbox"
              />
              <span className="hj-rating-label">{option.label}</span>
            </label>
          );
        })}
      </div>
    </li>
  );
};

const HafalanJourneyCard = ({ santri, userId, editable = false }) => {
  const santriId = santri?.id;
  const [source, setSource] = useState({ items: [], progressRows: [], journeyRows: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingKey, setSavingKey] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const requestRef = useRef(0);
  const savingRef = useRef(false);
  const scrollerRef = useRef(null);

  const loadData = useCallback(async () => {
    if (!santriId) return;
    const request = ++requestRef.current;
    setLoading(true);
    setError('');
    try {
      const [items, progressRows, journeyRows] = await Promise.all([
        fetchHafalanItems(null, 'TPQ'),
        fetchHafalanProgress([santriId]),
        fetchSantriHafalanJourney(santriId),
      ]);
      if (request === requestRef.current) setSource({ items, progressRows, journeyRows });
    } catch (loadError) {
      if (request === requestRef.current) setError(getAcademicErrorMessage(loadError));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [santriId]);

  useEffect(() => {
    loadData();
    return () => { requestRef.current += 1; };
  }, [loadData]);

  const journey = useMemo(() => buildHafalanJourney(source), [source]);
  const { stages, completedCount, currentStage } = journey;
  const currentKey = currentStage?.key || 'finishing';

  // Di layar sempit, jalur digeser agar tahap yang sedang ditempuh langsung terlihat.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (loading || !scroller) return;
    const index = HAFALAN_JOURNEY_STAGES.findIndex((stage) => stage.key === currentKey);
    const stopWidth = scroller.scrollWidth / HAFALAN_JOURNEY_STAGES.length;
    scroller.scrollLeft = (index + 0.5) * stopWidth - scroller.clientWidth / 2;
  }, [loading, currentKey]);

  const saveStage = async (stage, changes, message) => {
    if (savingRef.current) return;
    savingRef.current = true;
    const previousRow = source.journeyRows.find((row) => row.stage_key === stage.key);
    const replaceRow = (row) => setSource((current) => ({
      ...current,
      journeyRows: [...current.journeyRows.filter((item) => item.stage_key !== stage.key), ...(row ? [row] : [])],
    }));

    replaceRow({ stage_key: stage.key, is_completed: null, completed_at: null, strength: null, ...previousRow, ...changes });
    setSavingKey(stage.key);
    setSavedMessage('');
    try {
      replaceRow(await saveSantriHafalanJourneyStage({ santriId, stageKey: stage.key, changes, userId }));
      setSavedMessage(message);
    } catch (saveError) {
      replaceRow(previousRow);
      toast({ title: `${stage.label} belum tersimpan`, description: getAcademicErrorMessage(saveError), variant: 'destructive' });
    } finally {
      savingRef.current = false;
      setSavingKey('');
    }
  };

  const handleToggleComplete = (stage) => {
    const completed = !stage.completed;
    saveStage(
      stage,
      { is_completed: completed, completed_at: completed ? new Date().toISOString() : null },
      completed ? `${stage.label} ditandai selesai.` : `${stage.label} dibuka kembali.`,
    );
  };

  const handleStrengthChange = (stage, strength) => {
    const label = HAFALAN_STRENGTH_OPTIONS.find((option) => option.key === strength)?.label.toLowerCase();
    saveStage(stage, { strength }, label ? `${stage.label} dinilai ${label}.` : `Penilaian ${stage.label} dihapus.`);
  };

  const nickname = santri?.nama_panggilan || santri?.nama_lengkap?.trim().split(' ')[0] || 'Santri';
  const summary = currentStage
    ? `${nickname} sedang menempuh ${currentStage.label}.`
    : `${nickname} sudah menuntaskan seluruh tahap hafalan.`;

  return (
    <section className="hj-card" aria-labelledby="hj-title" aria-busy={loading}>
      <header className="hj-header">
        <div className="min-w-0">
          <h3 id="hj-title" className="hj-title">Peta Perjalanan Hafalan</h3>
          <p className="hj-subtitle" role={loading ? 'status' : undefined}>
            {loading ? 'Memuat perjalanan hafalan…' : (error ? 'Data perjalanan belum tersedia.' : summary)}
          </p>
        </div>
        {!loading && !error && (
          <p className="hj-count">
            <strong>{completedCount}</strong> dari {stages.length} tahap selesai
          </p>
        )}
      </header>

      {loading && <div className="hj-skeleton" aria-hidden="true" />}

      {!loading && error && (
        <div className="hj-error" role="alert">
          <p><strong>Peta perjalanan gagal dimuat.</strong> {error}</p>
          <Button type="button" variant="outline" size="sm" onClick={loadData}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />Coba lagi
          </Button>
        </div>
      )}

      {!loading && !error && (
        <>
          <div ref={scrollerRef} className="hj-scroller" tabIndex={0} role="region" aria-label="Jalur perjalanan hafalan">
            <div className="hj-scene">
              <Landscape />
              <ol className="hj-stops">
                {stages.map((stage, index) => (
                  <JourneyStop key={stage.key} stage={stage} index={index} putri={isPutri(santri)} />
                ))}
              </ol>
              <svg viewBox="0 0 30 60" className={cn('hj-goal', !currentStage && 'is-reached')} aria-hidden="true" focusable="false">
                <path d="M5 4 V59" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                <path d="M6.5 5.5 Q14 1.5 19 5.5 T28.5 5.5 V21 Q23 25 18 21 T6.5 21 Z" fill="currentColor" />
              </svg>
            </div>
          </div>

          <div className="hj-assessment">
            <div className="hj-assessment-head">
              <div>
                <h4 className="hj-assessment-title">Penilaian hafalan</h4>
                <p className="hj-row-meta">
                  {editable ? 'Tandai tahap yang selesai, lalu pilih seberapa kuat hafalannya.' : 'Kekuatan hafalan pada tahap yang sudah selesai.'}
                </p>
              </div>
              <p className="hj-saved" role="status">{savedMessage}</p>
            </div>
            <ul className="hj-rows">
              {stages.map((stage) => (
                <AssessmentRow
                  key={stage.key}
                  stage={stage}
                  editable={editable}
                  saving={savingKey === stage.key}
                  onToggleComplete={handleToggleComplete}
                  onStrengthChange={handleStrengthChange}
                />
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
};

export default HafalanJourneyCard;
