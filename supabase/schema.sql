-- =============================================================================
-- ShiftManager — Schema PostgreSQL (Supabase Cloud)
-- =============================================================================
-- Principi applicati:
--   1. Vincoli di dominio nativi nel DB (no-overlap GIST, riposo 11h, max 48h).
--   2. RLS abilitata su tutte le tabelle esposte in `public` con `TO authenticated`
--      e subquery `(select auth.uid())` per caching del planner.
--   3. Funzioni privilegiate (`SECURITY DEFINER`) isolate nello schema `private`,
--      con `SET search_path = ''` e permessi minimi.
--   4. Scambio turni 1:1 atomico via RPC `SECURITY INVOKER` con lock ordinato
--      anti-deadlock (`ORDER BY id FOR UPDATE`) e vincoli `DEFERRABLE`.
-- =============================================================================

-- Estensione necessaria per l'exclusion constraint composito (uuid =, tstzrange &&)
create extension if not exists btree_gist;

-- Schema privato non esposto da PostgREST per helper di sicurezza e trigger
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 1. TABELLE
-- -----------------------------------------------------------------------------

-- Profili applicativi collegati 1:1 ad auth.users
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) >= 2),
  email text not null unique,
  app_role text not null default 'employee' check (app_role in ('manager', 'employee')),
  job_role text not null default 'Operatore' check (char_length(trim(job_role)) >= 2),
  max_weekly_hours numeric(5, 2) not null default 48.00 check (max_weekly_hours > 0 and max_weekly_hours <= 48.00),
  min_rest_hours numeric(4, 2) not null default 11.00 check (min_rest_hours >= 11.00 and min_rest_hours <= 24.00),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Turni assegnati ai dipendenti
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  role_label text not null check (char_length(trim(role_label)) >= 2),
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shifts_valid_interval check (ends_at > starts_at),
  constraint shifts_max_duration check (ends_at - starts_at <= interval '13 hours'),
  -- Deferibile per consentire lo scambio 1:1 atomico di turni sovrapposti
  constraint shifts_no_overlap_excl exclude using gist (
    employee_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) deferrable initially deferred
);

create index if not exists idx_shifts_starts_at on public.shifts (starts_at);
create index if not exists idx_shifts_employee_starts on public.shifts (employee_id, starts_at);

-- Ferie, permessi e indisponibilita (date pure disaccoppiate da ore/fusi)
create table if not exists public.unavailabilities (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  kind text not null check (kind in ('ferie', 'permesso', 'indisponibilita')),
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint unavailabilities_valid_dates check (end_date >= start_date),
  constraint unavailabilities_max_span check (end_date - start_date <= 60)
);

create index if not exists idx_unavailabilities_employee_dates
  on public.unavailabilities (employee_id, start_date, end_date);
create index if not exists idx_unavailabilities_status
  on public.unavailabilities (status);

-- Richieste di cessione turno o scambio 1:1 tra dipendenti
create table if not exists public.shift_swap_requests (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id) on delete cascade,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  target_employee_id uuid not null references public.profiles (id) on delete cascade,
  target_shift_id uuid references public.shifts (id) on delete cascade,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint swap_distinct_employees check (requester_id <> target_employee_id),
  constraint swap_distinct_shifts check (target_shift_id is null or target_shift_id <> shift_id)
);

-- Un turno puo avere al massimo una richiesta di cambio attiva alla volta
create unique index if not exists idx_swap_one_pending_per_shift
  on public.shift_swap_requests (shift_id)
  where status = 'pending';

create index if not exists idx_swap_requester on public.shift_swap_requests (requester_id);
create index if not exists idx_swap_target_employee on public.shift_swap_requests (target_employee_id);
create index if not exists idx_swap_status on public.shift_swap_requests (status);

-- -----------------------------------------------------------------------------
-- 2. FUNZIONI HELPER & TRIGGER
-- -----------------------------------------------------------------------------

-- Verifica ruolo manager attivo senza esporre ricorsioni RLS su profiles
create or replace function private.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and app_role = 'manager'
      and is_active = true
  );
$$;

revoke all on function private.is_manager() from public, anon;
grant execute on function private.is_manager() to authenticated;

-- Aggiorna updated_at ad ogni UPDATE
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();

create trigger trg_shifts_updated_at
  before update on public.shifts
  for each row execute function private.touch_updated_at();

create trigger trg_unavailabilities_updated_at
  before update on public.unavailabilities
  for each row execute function private.touch_updated_at();

create trigger trg_swap_requests_updated_at
  before update on public.shift_swap_requests
  for each row execute function private.touch_updated_at();

-- Crea automaticamente il profilo alla registrazione in auth.users.
-- Sicurezza: app_role e sempre forzato a 'employee' (mai letto da user_metadata).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
begin
  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Nuovo Utente'
  );

  insert into public.profiles (id, full_name, email, app_role)
  values (new.id, v_full_name, new.email, 'employee')
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Impedisce ai non-manager di modificare campi privilegiati sul proprio profilo
create or replace function private.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_manager() then
    if new.app_role is distinct from old.app_role
       or new.max_weekly_hours is distinct from old.max_weekly_hours
       or new.min_rest_hours is distinct from old.min_rest_hours
       or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email then
      raise exception 'FORBIDDEN: Solo un manager puo modificare ruolo, soglie contrattuali, stato o email.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_guard_profile_update
  before update on public.profiles
  for each row execute function private.guard_profile_update();

-- Validazione vincoli reali sui turni (riposo 11h, max 48h settimanali, indisponibilita).
-- Definita DEFERRABLE INITIALLY DEFERRED per permettere lo scambio 1:1 atomico.
create or replace function private.validate_shift_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_shift_start_date date;
  v_shift_end_date date;
  v_prev_end timestamptz;
  v_next_start timestamptz;
  v_week_start timestamp;
  v_week_end timestamp;
  v_weekly_hours numeric(8, 2);
  v_min_rest interval;
begin
  -- Se la riga e stata eliminata prima della fine della transazione, nulla da validare
  if not exists (select 1 from public.shifts where id = new.id) then
    return null;
  end if;

  -- Serializza le verifiche per singolo dipendente
  select *
  into v_profile
  from public.profiles
  where id = new.employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND: Profilo dipendente inesistente.'
      using errcode = '23503';
  end if;

  if not v_profile.is_active then
    raise exception 'EMPLOYEE_INACTIVE: Impossibile assegnare turni a un dipendente disattivato.'
      using errcode = 'P0001';
  end if;

  -- 1. Controllo conflitto con indisponibilita approvate (fuso Europe/Rome)
  v_shift_start_date := (new.starts_at at time zone 'Europe/Rome')::date;
  v_shift_end_date := ((new.ends_at - interval '1 microsecond') at time zone 'Europe/Rome')::date;

  if exists (
    select 1
    from public.unavailabilities u
    where u.employee_id = new.employee_id
      and u.status = 'approved'
      and daterange(u.start_date, u.end_date, '[]')
          && daterange(v_shift_start_date, v_shift_end_date, '[]')
  ) then
    raise exception 'UNAVAILABILITY_CONFLICT: Il dipendente ha ferie o indisponibilita approvate in queste date.'
      using errcode = 'P0001';
  end if;

  -- 2. Controllo riposo minimo consecutivo (default 11 ore ex D.Lgs. 66/2003)
  v_min_rest := make_interval(mins => round(v_profile.min_rest_hours * 60)::integer);

  select max(s.ends_at)
  into v_prev_end
  from public.shifts s
  where s.employee_id = new.employee_id
    and s.id <> new.id
    and s.ends_at <= new.starts_at;

  if v_prev_end is not null and (new.starts_at - v_prev_end) < v_min_rest then
    raise exception 'REST_PERIOD_VIOLATION: Riposo insufficiente rispetto al turno precedente (minimo % ore).', v_profile.min_rest_hours
      using errcode = 'P0001';
  end if;

  select min(s.starts_at)
  into v_next_start
  from public.shifts s
  where s.employee_id = new.employee_id
    and s.id <> new.id
    and s.starts_at >= new.ends_at;

  if v_next_start is not null and (v_next_start - new.ends_at) < v_min_rest then
    raise exception 'REST_PERIOD_VIOLATION: Riposo insufficiente rispetto al turno successivo (minimo % ore).', v_profile.min_rest_hours
      using errcode = 'P0001';
  end if;

  -- 3. Controllo tetto ore settimanali nella settimana ISO locale (default 48 ore)
  v_week_start := date_trunc('week', new.starts_at at time zone 'Europe/Rome');
  v_week_end := v_week_start + interval '7 days';

  select coalesce(
    round(
      sum(extract(epoch from (s.ends_at - s.starts_at))::numeric / 3600.0),
      2
    ),
    0.00
  )
  into v_weekly_hours
  from public.shifts s
  where s.employee_id = new.employee_id
    and (s.starts_at at time zone 'Europe/Rome') >= v_week_start
    and (s.starts_at at time zone 'Europe/Rome') < v_week_end;

  if v_weekly_hours > v_profile.max_weekly_hours then
    raise exception 'WEEKLY_HOURS_EXCEEDED: Totale settimanale (% h) superiore al limite di % h.', v_weekly_hours, v_profile.max_weekly_hours
      using errcode = 'P0001';
  end if;

  return null;
end;
$$;

drop trigger if exists trg_validate_shift_rules on public.shifts;
create constraint trigger trg_validate_shift_rules
  after insert or update on public.shifts
  deferrable initially deferred
  for each row execute function private.validate_shift_rules();

-- Impedisce di approvare un'indisponibilita se esistono gia turni assegnati nel periodo
create or replace function private.validate_unavailability_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'approved' then
    if exists (
      select 1
      from public.shifts s
      where s.employee_id = new.employee_id
        and daterange(
              (s.starts_at at time zone 'Europe/Rome')::date,
              ((s.ends_at - interval '1 microsecond') at time zone 'Europe/Rome')::date,
              '[]'
            ) && daterange(new.start_date, new.end_date, '[]')
    ) then
      raise exception 'SHIFTS_EXIST_IN_PERIOD: Esistono gia turni assegnati nelle date selezionate. Rimuoverli o sostituirli prima di approvare.'
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_validate_unavailability_approval
  before insert or update on public.unavailabilities
  for each row execute function private.validate_unavailability_approval();

-- Verifica coerenza ownership alla creazione di una richiesta di cambio turno
create or replace function private.validate_swap_request_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_shift_owner uuid;
  v_target_shift_owner uuid;
  v_target_active boolean;
begin
  select s.employee_id
  into v_shift_owner
  from public.shifts s
  where s.id = new.shift_id;

  if not found or v_shift_owner <> new.requester_id then
    raise exception 'INVALID_SHIFT_OWNER: Il turno indicato non appartiene al richiedente.'
      using errcode = 'P0001';
  end if;

  select p.is_active
  into v_target_active
  from public.profiles p
  where p.id = new.target_employee_id;

  if not found or not v_target_active then
    raise exception 'TARGET_EMPLOYEE_INACTIVE: Il collega selezionato non e attivo.'
      using errcode = 'P0001';
  end if;

  if new.target_shift_id is not null then
    select s.employee_id
    into v_target_shift_owner
    from public.shifts s
    where s.id = new.target_shift_id;

    if not found or v_target_shift_owner <> new.target_employee_id then
      raise exception 'INVALID_TARGET_SHIFT: Il turno proposto in cambio non appartiene al collega destinatario.'
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_validate_swap_request_insert
  before insert on public.shift_swap_requests
  for each row execute function private.validate_swap_request_insert();

-- -----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) & DATA API GRANTS
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.shifts enable row level security;
alter table public.unavailabilities enable row level security;
alter table public.shift_swap_requests enable row level security;

revoke all on public.profiles, public.shifts, public.unavailabilities, public.shift_swap_requests from anon;
grant select, insert, update, delete on public.profiles, public.shifts, public.unavailabilities, public.shift_swap_requests to authenticated;

-- PROFILES
create policy profiles_select_authenticated
  on public.profiles for select
  to authenticated
  using (true);

create policy profiles_insert_manager
  on public.profiles for insert
  to authenticated
  with check ((select private.is_manager()));

create policy profiles_update_self_or_manager
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()) or (select private.is_manager()))
  with check (id = (select auth.uid()) or (select private.is_manager()));

create policy profiles_delete_manager
  on public.profiles for delete
  to authenticated
  using ((select private.is_manager()));

-- SHIFTS (griglia di team visibile a tutti i colleghi autenticati, gestibile solo da manager)
create policy shifts_select_authenticated
  on public.shifts for select
  to authenticated
  using (true);

create policy shifts_insert_manager
  on public.shifts for insert
  to authenticated
  with check ((select private.is_manager()));

create policy shifts_update_manager
  on public.shifts for update
  to authenticated
  using ((select private.is_manager()))
  with check ((select private.is_manager()));

create policy shifts_delete_manager
  on public.shifts for delete
  to authenticated
  using ((select private.is_manager()));

-- UNAVAILABILITIES
create policy unavailabilities_select_own_or_manager
  on public.unavailabilities for select
  to authenticated
  using (employee_id = (select auth.uid()) or (select private.is_manager()));

create policy unavailabilities_insert_own_or_manager
  on public.unavailabilities for insert
  to authenticated
  with check (
    (select private.is_manager())
    or (
      employee_id = (select auth.uid())
      and status = 'pending'
      and reviewed_by is null
      and reviewed_at is null
    )
  );

create policy unavailabilities_update_own_pending_or_manager
  on public.unavailabilities for update
  to authenticated
  using (
    (select private.is_manager())
    or (employee_id = (select auth.uid()) and status = 'pending')
  )
  with check (
    (select private.is_manager())
    or (
      employee_id = (select auth.uid())
      and status = 'pending'
      and reviewed_by is null
      and reviewed_at is null
    )
  );

create policy unavailabilities_delete_own_pending_or_manager
  on public.unavailabilities for delete
  to authenticated
  using (
    (select private.is_manager())
    or (employee_id = (select auth.uid()) and status = 'pending')
  );

-- SHIFT SWAP REQUESTS
create policy swap_select_involved_or_manager
  on public.shift_swap_requests for select
  to authenticated
  using (
    (select private.is_manager())
    or requester_id = (select auth.uid())
    or target_employee_id = (select auth.uid())
  );

create policy swap_insert_own_or_manager
  on public.shift_swap_requests for insert
  to authenticated
  with check (
    (select private.is_manager())
    or (
      requester_id = (select auth.uid())
      and status = 'pending'
      and reviewed_by is null
      and reviewed_at is null
    )
  );

create policy swap_update_cancel_own_or_manager
  on public.shift_swap_requests for update
  to authenticated
  using (
    (select private.is_manager())
    or (requester_id = (select auth.uid()) and status = 'pending')
  )
  with check (
    (select private.is_manager())
    or (
      requester_id = (select auth.uid())
      and status = 'cancelled'
      and reviewed_by is null
      and reviewed_at is null
    )
  );

create policy swap_delete_manager
  on public.shift_swap_requests for delete
  to authenticated
  using ((select private.is_manager()));

-- -----------------------------------------------------------------------------
-- 4. RPC TRANSAZIONALI ACID (SECURITY INVOKER)
-- -----------------------------------------------------------------------------

-- Approvazione o rifiuto atomico di una richiesta di cambio/cessione turno
create or replace function public.review_shift_swap(
  p_request_id uuid,
  p_decision text
)
returns public.shift_swap_requests
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_manager_id uuid := (select auth.uid());
  v_req public.shift_swap_requests%rowtype;
  v_shift_owner uuid;
  v_target_shift_owner uuid;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Solo un manager puo approvare o rifiutare cambi turno.'
      using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_DECISION: Decisione non valida (%). Usare approved o rejected.', p_decision
      using errcode = '22023';
  end if;

  select *
  into v_req
  from public.shift_swap_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'SWAP_REQUEST_NOT_FOUND: Richiesta di cambio turno inesistente.'
      using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'INVALID_STATE: La richiesta e gia stata chiusa con stato %.', v_req.status
      using errcode = 'P0001';
  end if;

  if p_decision = 'rejected' then
    update public.shift_swap_requests
    set status = 'rejected',
        reviewed_by = v_manager_id,
        reviewed_at = now()
    where id = p_request_id
    returning * into v_req;

    return v_req;
  end if;

  -- Lock deterministico in ordine crescente di UUID per prevenire deadlock
  perform 1
  from public.profiles
  where id in (v_req.requester_id, v_req.target_employee_id)
  order by id
  for update;

  perform 1
  from public.shifts
  where id in (v_req.shift_id, coalesce(v_req.target_shift_id, v_req.shift_id))
  order by id
  for update;

  select employee_id into v_shift_owner
  from public.shifts
  where id = v_req.shift_id;

  if not found or v_shift_owner <> v_req.requester_id then
    raise exception 'STALE_SWAP_REQUEST: Il turno originario ha cambiato assegnazione.'
      using errcode = 'P0001';
  end if;

  if v_req.target_shift_id is not null then
    select employee_id into v_target_shift_owner
    from public.shifts
    where id = v_req.target_shift_id;

    if not found or v_target_shift_owner <> v_req.target_employee_id then
      raise exception 'STALE_SWAP_REQUEST: Il turno del collega ha cambiato assegnazione.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Scambio o cessione atomica in un singolo statement
  update public.shifts
  set employee_id = case id
    when v_req.shift_id then v_req.target_employee_id
    when v_req.target_shift_id then v_req.requester_id
    else employee_id
  end
  where id in (v_req.shift_id, coalesce(v_req.target_shift_id, v_req.shift_id));

  update public.shift_swap_requests
  set status = 'approved',
      reviewed_by = v_manager_id,
      reviewed_at = now()
  where id = p_request_id
  returning * into v_req;

  -- Chiude eventuali altre richieste pendenti rimaste sul turno ricevuto
  if v_req.target_shift_id is not null then
    update public.shift_swap_requests
    set status = 'cancelled',
        note = coalesce(note || ' | ', '') || 'Annullata automaticamente per scambio approvato.'
    where shift_id = v_req.target_shift_id
      and status = 'pending'
      and id <> p_request_id;
  end if;

  -- Verifica immediata di no-overlap, riposo minimo 11h, tetto 48h e indisponibilita
  set constraints all immediate;

  return v_req;
end;
$$;

revoke all on function public.review_shift_swap(uuid, text) from public, anon;
grant execute on function public.review_shift_swap(uuid, text) to authenticated;

-- Approvazione o rifiuto atomico di ferie/indisponibilita
create or replace function public.review_unavailability(
  p_request_id uuid,
  p_decision text
)
returns public.unavailabilities
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_manager_id uuid := (select auth.uid());
  v_row public.unavailabilities%rowtype;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Solo un manager puo approvare o rifiutare indisponibilita.'
      using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_DECISION: Decisione non valida (%). Usare approved o rejected.', p_decision
      using errcode = '22023';
  end if;

  select *
  into v_row
  from public.unavailabilities
  where id = p_request_id
  for update;

  if not found then
    raise exception 'UNAVAILABILITY_NOT_FOUND: Richiesta di indisponibilita inesistente.'
      using errcode = 'P0002';
  end if;

  if v_row.status <> 'pending' then
    raise exception 'INVALID_STATE: La richiesta e gia stata chiusa con stato %.', v_row.status
      using errcode = 'P0001';
  end if;

  -- Lock sul profilo per serializzare rispetto ad assegnazioni turni concorrenti
  perform 1
  from public.profiles
  where id = v_row.employee_id
  for update;

  update public.unavailabilities
  set status = p_decision,
      reviewed_by = v_manager_id,
      reviewed_at = now()
  where id = p_request_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.review_unavailability(uuid, text) from public, anon;
grant execute on function public.review_unavailability(uuid, text) to authenticated;
