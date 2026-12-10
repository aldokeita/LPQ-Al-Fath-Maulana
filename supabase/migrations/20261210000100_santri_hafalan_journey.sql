-- Purpose: peta perjalanan hafalan santri (6 tahap) beserta penilaian kekuatan tiap tahap.
-- Safety: additive only; satu tabel baru dengan RLS yang mengikuti cakupan hafalan_progress.

create table if not exists public.santri_hafalan_journey (
  santri_id uuid not null references public.santri(id) on delete cascade,
  stage_key text not null,
  -- null = belum diputuskan guru; aplikasi memakai capaian materi hafalan sebagai gantinya.
  is_completed boolean,
  completed_at timestamptz,
  strength text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key (santri_id, stage_key),
  constraint santri_hafalan_journey_stage_check check (stage_key in (
    'doa_harian', 'bacaan_sholat', 'surat_pendek', 'gharib', 'tajwid', 'finishing'
  )),
  constraint santri_hafalan_journey_strength_check check (
    strength is null or strength in ('sangat_kuat', 'kuat', 'perlu_diperbaiki')
  )
);

drop trigger if exists set_santri_hafalan_journey_updated_at on public.santri_hafalan_journey;
create trigger set_santri_hafalan_journey_updated_at
  before update on public.santri_hafalan_journey
  for each row execute function public.set_updated_at();

alter table public.santri_hafalan_journey enable row level security;

create policy santri_hafalan_journey_select_scope
  on public.santri_hafalan_journey for select to authenticated
  using (
    public.is_admin()
    or santri_id = auth.uid()
    or public.guru_has_santri_access(santri_id)
    or public.pentashih_has_santri_access(santri_id)
  );
create policy santri_hafalan_journey_insert_scope
  on public.santri_hafalan_journey for insert to authenticated
  with check (public.is_admin() or public.guru_has_santri_access(santri_id));
create policy santri_hafalan_journey_update_scope
  on public.santri_hafalan_journey for update to authenticated
  using (public.is_admin() or public.guru_has_santri_access(santri_id))
  with check (public.is_admin() or public.guru_has_santri_access(santri_id));

revoke all on public.santri_hafalan_journey from anon;
grant select, insert, update on public.santri_hafalan_journey to authenticated;
grant all on public.santri_hafalan_journey to service_role;

notify pgrst, 'reload schema';
