-- =============================================================================
-- ShiftManager — Schema Canonico PostgreSQL v2 (Supabase Cloud)
-- =============================================================================
-- Principi applicati:
--   1. Vincoli di dominio nativi nel DB (no-overlap GIST, riposo >= 11h,
--      tetto <= 48h, durata turno <= 13h, permessi orari, no richieste doppie).
--   2. RLS abilitata su tutte le tabelle esposte in `public` con `TO authenticated`
--      e subquery `(select auth.uid())` per caching del planner.
--   3. Privacy profili: email e soglie visibili solo a se stessi e ai Manager;
--      directory colleghi read-only in `public.team_directory` sincronizzata
--      da trigger `private.sync_team_directory()` (zero SECURITY DEFINER in public).
--   4. Utenti auto-registrati iniziano `in attesa` (`is_active = false`) e sono
--      bloccati dalla RLS finche un Manager non li abilita.
--   5. Scambio turni a 2 step e bacheca aperta con lock ordinato anti-deadlock
--      (`ORDER BY id FOR UPDATE`) e vincoli `DEFERRABLE`.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 1. TABELLE
-- -----------------------------------------------------------------------------

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) >= 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.operational_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) >= 2),
  department_id uuid references public.departments (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_operational_roles_department_id
  on public.operational_roles (department_id);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) >= 2),
  email text not null unique,
  app_role text not null default 'employee' check (app_role in ('manager', 'employee')),
  job_role text not null default 'Operatore' check (char_length(trim(job_role)) >= 2),
  department_id uuid references public.departments (id) on delete set null,
  contract_weekly_hours numeric(5, 2) not null default 40.00,
  max_weekly_hours numeric(5, 2) not null default 48.00 check (max_weekly_hours > 0 and max_weekly_hours <= 48.00),
  min_rest_hours numeric(4, 2) not null default 11.00 check (min_rest_hours >= 11.00 and min_rest_hours <= 24.00),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_contract_hours_range check (contract_weekly_hours > 0 and contract_weekly_hours <= 48.00),
  constraint profiles_contract_le_max check (contract_weekly_hours <= max_weekly_hours)
);

create index if not exists idx_profiles_department_id
  on public.profiles (department_id);

-- Directory pubblica di team read-only (senza email ne soglie contrattuali)
create table if not exists public.team_directory (
  id uuid primary key references public.profiles (id) on delete cascade,
  full_name text not null,
  job_role text not null,
  department_id uuid references public.departments (id) on delete set null,
  app_role text not null,
  is_active boolean not null
);

create index if not exists idx_team_directory_department_id
  on public.team_directory (department_id);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  role_label text,
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shifts_valid_interval check (ends_at > starts_at),
  constraint shifts_max_duration check (ends_at - starts_at <= interval '13 hours'),
  constraint shifts_role_label_valid check (role_label is null or char_length(trim(role_label)) >= 2),
  constraint shifts_no_overlap_excl exclude using gist (
    employee_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) deferrable initially deferred
);

create index if not exists idx_shifts_starts_at on public.shifts (starts_at);
create index if not exists idx_shifts_employee_starts on public.shifts (employee_id, starts_at);
create index if not exists idx_shifts_created_by on public.shifts (created_by);

create table if not exists public.unavailabilities (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  start_time time,
  end_time time,
  kind text not null check (kind in ('ferie', 'permesso', 'indisponibilita')),
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint unavailabilities_valid_dates check (end_date >= start_date),
  constraint unavailabilities_max_span check (end_date - start_date <= 60),
  constraint unavailabilities_time_consistency check (
    (start_time is null and end_time is null)
    or (
      start_time is not null
      and end_time is not null
      and end_time > start_time
      and kind = 'permesso'
      and start_date = end_date
    )
  )
);

create index if not exists idx_unavailabilities_employee_dates
  on public.unavailabilities (employee_id, start_date, end_date);
create index if not exists idx_unavailabilities_status
  on public.unavailabilities (status);
create index if not exists idx_unavailabilities_reviewed_by
  on public.unavailabilities (reviewed_by);

create table if not exists public.shift_swap_requests (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id) on delete cascade,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  target_employee_id uuid references public.profiles (id) on delete cascade,
  target_shift_id uuid references public.shifts (id) on delete cascade,
  note text,
  status text not null default 'pending_colleague' check (
    status in (
      'open',
      'pending_colleague',
      'pending_manager',
      'approved',
      'declined_by_colleague',
      'rejected',
      'cancelled'
    )
  ),
  colleague_responded_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint swap_distinct_employees check (target_employee_id is null or requester_id <> target_employee_id),
  constraint swap_distinct_shifts check (target_shift_id is null or target_shift_id <> shift_id),
  constraint swap_open_consistency check (
    (status = 'open' and target_employee_id is null and target_shift_id is null)
    or (status <> 'open' and target_employee_id is not null)
    or status = 'cancelled'
  )
);

create unique index if not exists idx_swap_one_active_per_shift
  on public.shift_swap_requests (shift_id)
  where status in ('open', 'pending_colleague', 'pending_manager');

create index if not exists idx_swap_requester on public.shift_swap_requests (requester_id);
create index if not exists idx_swap_target_employee on public.shift_swap_requests (target_employee_id);
create index if not exists idx_swap_status on public.shift_swap_requests (status);
create index if not exists idx_swap_reviewed_by on public.shift_swap_requests (reviewed_by);
create index if not exists idx_swap_target_shift on public.shift_swap_requests (target_shift_id);

-- -----------------------------------------------------------------------------
-- 2. FUNZIONI HELPER & TRIGGER
-- -----------------------------------------------------------------------------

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

create or replace function private.is_active_user()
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
      and is_active = true
  );
$$;

revoke all on function private.is_active_user() from public, anon;
grant execute on function private.is_active_user() to authenticated;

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

create trigger trg_departments_updated_at
  before update on public.departments
  for each row execute function private.touch_updated_at();

create trigger trg_operational_roles_updated_at
  before update on public.operational_roles
  for each row execute function private.touch_updated_at();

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

  insert into public.profiles (id, full_name, email, app_role, is_active)
  values (new.id, v_full_name, new.email, 'employee', false)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_manager() then
    if new.app_role is distinct from old.app_role
       or new.job_role is distinct from old.job_role
       or new.department_id is distinct from old.department_id
       or new.contract_weekly_hours is distinct from old.contract_weekly_hours
       or new.max_weekly_hours is distinct from old.max_weekly_hours
       or new.min_rest_hours is distinct from old.min_rest_hours
       or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email then
      raise exception 'FORBIDDEN: Solo un manager puo modificare ruolo, reparto, soglie contrattuali, stato o email.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_guard_profile_update
  before update on public.profiles
  for each row execute function private.guard_profile_update();

create or replace function private.sync_team_directory()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.team_directory (
    id, full_name, job_role, department_id, app_role, is_active
  ) values (
    new.id, new.full_name, new.job_role, new.department_id, new.app_role, new.is_active
  )
  on conflict (id) do update
  set full_name = excluded.full_name,
      job_role = excluded.job_role,
      department_id = excluded.department_id,
      app_role = excluded.app_role,
      is_active = excluded.is_active;

  return new;
end;
$$;

revoke all on function private.sync_team_directory() from public, anon, authenticated;

drop trigger if exists trg_profiles_sync_directory on public.profiles;
create trigger trg_profiles_sync_directory
  after insert or update on public.profiles
  for each row execute function private.sync_team_directory();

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
  if not exists (select 1 from public.shifts where id = new.id) then
    return null;
  end if;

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
    raise exception 'EMPLOYEE_INACTIVE: Impossibile assegnare turni a un dipendente disattivato o in attesa.'
      using errcode = 'P0001';
  end if;

  v_shift_start_date := (new.starts_at at time zone 'Europe/Rome')::date;
  v_shift_end_date := ((new.ends_at - interval '1 microsecond') at time zone 'Europe/Rome')::date;

  if exists (
    select 1
    from public.unavailabilities u
    where u.employee_id = new.employee_id
      and u.status = 'approved'
      and (
        (
          u.start_time is null
          and daterange(u.start_date, u.end_date, '[]')
              && daterange(v_shift_start_date, v_shift_end_date, '[]')
        )
        or (
          u.start_time is not null
          and tstzrange(new.starts_at, new.ends_at, '[)')
              && tstzrange(
                   (u.start_date + u.start_time) at time zone 'Europe/Rome',
                   (u.start_date + u.end_time) at time zone 'Europe/Rome',
                   '[)'
                 )
        )
      )
  ) then
    raise exception 'UNAVAILABILITY_CONFLICT: Il dipendente ha ferie, permessi o indisponibilita approvate in questo periodo.'
      using errcode = 'P0001';
  end if;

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

create or replace function private.validate_unavailability_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1
  from public.profiles
  where id = new.employee_id
  for update;

  if new.status in ('pending', 'approved') then
    if exists (
      select 1
      from public.unavailabilities u
      where u.employee_id = new.employee_id
        and u.id <> new.id
        and u.status in ('pending', 'approved')
        and daterange(u.start_date, u.end_date, '[]')
            && daterange(new.start_date, new.end_date, '[]')
        and (
          u.start_time is null
          or new.start_time is null
          or tsrange(
               '2000-01-01'::date + u.start_time,
               '2000-01-01'::date + u.end_time,
               '[)'
             ) && tsrange(
               '2000-01-01'::date + new.start_time,
               '2000-01-01'::date + new.end_time,
               '[)'
             )
        )
    ) then
      raise exception 'UNAVAILABILITY_OVERLAP: Esiste gia una richiesta pendente o approvata che si sovrappone a questo periodo.'
        using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'approved' then
    if new.start_time is null then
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
    else
      if exists (
        select 1
        from public.shifts s
        where s.employee_id = new.employee_id
          and tstzrange(s.starts_at, s.ends_at, '[)')
              && tstzrange(
                   (new.start_date + new.start_time) at time zone 'Europe/Rome',
                   (new.start_date + new.end_time) at time zone 'Europe/Rome',
                   '[)'
                 )
      ) then
        raise exception 'SHIFTS_EXIST_IN_PERIOD: Esiste gia un turno assegnato nella fascia oraria del permesso.'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_validate_unavailability_approval
  before insert or update on public.unavailabilities
  for each row execute function private.validate_unavailability_approval();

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

  if new.target_employee_id is null then
    if new.status <> 'open' or new.target_shift_id is not null then
      raise exception 'INVALID_OPEN_SWAP: Una cessione aperta non puo avere destinatario o turno in cambio.'
        using errcode = '22023';
    end if;
    return new;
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

create or replace function private.guard_swap_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is not null and not private.is_manager() then
    if new.shift_id is distinct from old.shift_id
       or new.requester_id is distinct from old.requester_id
       or new.target_shift_id is distinct from old.target_shift_id
       or new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at
       or new.review_note is distinct from old.review_note then
      raise exception 'FORBIDDEN: Modifica di campi riservati della richiesta cambio turno.'
        using errcode = '42501';
    end if;

    if not (
      (
        old.requester_id = v_uid
        and old.status in ('open', 'pending_colleague', 'pending_manager')
        and new.status = 'cancelled'
        and new.target_employee_id is not distinct from old.target_employee_id
      )
      or (
        old.target_employee_id = v_uid
        and old.status = 'pending_colleague'
        and new.status in ('pending_manager', 'declined_by_colleague')
        and new.target_employee_id is not distinct from old.target_employee_id
      )
      or (
        old.status = 'open'
        and old.target_employee_id is null
        and old.requester_id <> v_uid
        and new.target_employee_id = v_uid
        and new.status = 'pending_manager'
      )
    ) then
      raise exception 'FORBIDDEN: Transizione di stato non consentita per il ruolo corrente.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_guard_swap_update
  before update on public.shift_swap_requests
  for each row execute function private.guard_swap_update();

-- -----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) & DATA API GRANTS
-- -----------------------------------------------------------------------------

alter table public.departments enable row level security;
alter table public.operational_roles enable row level security;
alter table public.profiles enable row level security;
alter table public.team_directory enable row level security;
alter table public.shifts enable row level security;
alter table public.unavailabilities enable row level security;
alter table public.shift_swap_requests enable row level security;

revoke all on public.departments, public.operational_roles, public.profiles, public.team_directory, public.shifts, public.unavailabilities, public.shift_swap_requests from anon;
revoke all on public.team_directory from authenticated;
grant select on public.team_directory to authenticated;
grant select, insert, update, delete on public.departments, public.operational_roles, public.profiles, public.shifts, public.unavailabilities, public.shift_swap_requests to authenticated;

-- DEPARTMENTS
create policy departments_select_active
  on public.departments for select
  to authenticated
  using ((select private.is_active_user()));

create policy departments_insert_manager
  on public.departments for insert
  to authenticated
  with check ((select private.is_manager()));

create policy departments_update_manager
  on public.departments for update
  to authenticated
  using ((select private.is_manager()))
  with check ((select private.is_manager()));

create policy departments_delete_manager
  on public.departments for delete
  to authenticated
  using ((select private.is_manager()));

-- OPERATIONAL ROLES
create policy operational_roles_select_active
  on public.operational_roles for select
  to authenticated
  using ((select private.is_active_user()));

create policy operational_roles_insert_manager
  on public.operational_roles for insert
  to authenticated
  with check ((select private.is_manager()));

create policy operational_roles_update_manager
  on public.operational_roles for update
  to authenticated
  using ((select private.is_manager()))
  with check ((select private.is_manager()));

create policy operational_roles_delete_manager
  on public.operational_roles for delete
  to authenticated
  using ((select private.is_manager()));

-- PROFILES
create policy profiles_select_self_or_manager
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or (select private.is_manager()));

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

-- TEAM DIRECTORY (read-only per utenti attivi)
create policy team_directory_select_active
  on public.team_directory for select
  to authenticated
  using ((select private.is_active_user()));

-- SHIFTS
create policy shifts_select_active_users
  on public.shifts for select
  to authenticated
  using ((select private.is_active_user()));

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
  using (
    (select private.is_manager())
    or ((select private.is_active_user()) and employee_id = (select auth.uid()))
  );

create policy unavailabilities_insert_own_or_manager
  on public.unavailabilities for insert
  to authenticated
  with check (
    (select private.is_manager())
    or (
      (select private.is_active_user())
      and employee_id = (select auth.uid())
      and status = 'pending'
      and reviewed_by is null
      and reviewed_at is null
      and review_note is null
    )
  );

create policy unavailabilities_update_own_pending_or_manager
  on public.unavailabilities for update
  to authenticated
  using (
    (select private.is_manager())
    or ((select private.is_active_user()) and employee_id = (select auth.uid()) and status = 'pending')
  )
  with check (
    (select private.is_manager())
    or (
      (select private.is_active_user())
      and employee_id = (select auth.uid())
      and status = 'pending'
      and reviewed_by is null
      and reviewed_at is null
      and review_note is null
    )
  );

create policy unavailabilities_delete_own_pending_or_manager
  on public.unavailabilities for delete
  to authenticated
  using (
    (select private.is_manager())
    or ((select private.is_active_user()) and employee_id = (select auth.uid()) and status = 'pending')
  );

-- SHIFT SWAP REQUESTS
create policy swap_select_involved_open_or_manager
  on public.shift_swap_requests for select
  to authenticated
  using (
    (select private.is_manager())
    or (
      (select private.is_active_user())
      and (
        requester_id = (select auth.uid())
        or target_employee_id = (select auth.uid())
        or status = 'open'
      )
    )
  );

create policy swap_insert_own_or_manager
  on public.shift_swap_requests for insert
  to authenticated
  with check (
    (select private.is_manager())
    or (
      (select private.is_active_user())
      and requester_id = (select auth.uid())
      and (
        (status = 'open' and target_employee_id is null and target_shift_id is null)
        or (status = 'pending_colleague' and target_employee_id is not null)
      )
      and reviewed_by is null
      and reviewed_at is null
      and review_note is null
      and colleague_responded_at is null
    )
  );

create policy swap_update_participants_or_manager
  on public.shift_swap_requests for update
  to authenticated
  using (
    (select private.is_manager())
    or (
      (select private.is_active_user())
      and (
        (requester_id = (select auth.uid()) and status in ('open', 'pending_colleague', 'pending_manager'))
        or (target_employee_id = (select auth.uid()) and status = 'pending_colleague')
        or (status = 'open' and requester_id <> (select auth.uid()))
      )
    )
  )
  with check (
    (select private.is_manager())
    or (
      (select private.is_active_user())
      and reviewed_by is null
      and reviewed_at is null
      and review_note is null
      and (
        (requester_id = (select auth.uid()) and status = 'cancelled')
        or (target_employee_id = (select auth.uid()) and status in ('pending_manager', 'declined_by_colleague'))
      )
    )
  );

create policy swap_delete_manager
  on public.shift_swap_requests for delete
  to authenticated
  using ((select private.is_manager()));

-- -----------------------------------------------------------------------------
-- 4. RPC & FUNZIONI APPLICATIVE (tutte SECURITY INVOKER)
-- -----------------------------------------------------------------------------

create or replace function public.respond_to_shift_swap(
  p_request_id uuid,
  p_accept boolean
)
returns public.shift_swap_requests
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_req public.shift_swap_requests%rowtype;
begin
  if not private.is_active_user() then
    raise exception 'FORBIDDEN: Account non attivo o non autorizzato.'
      using errcode = '42501';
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

  if v_req.target_employee_id is distinct from v_user_id then
    raise exception 'FORBIDDEN: Solo il collega destinatario puo rispondere a questa proposta.'
      using errcode = '42501';
  end if;

  if v_req.status <> 'pending_colleague' then
    raise exception 'INVALID_STATE: La richiesta non e piu in attesa di risposta del collega (stato: %).', v_req.status
      using errcode = 'P0001';
  end if;

  update public.shift_swap_requests
  set status = case when p_accept then 'pending_manager' else 'declined_by_colleague' end,
      colleague_responded_at = now()
  where id = p_request_id
  returning * into v_req;

  return v_req;
end;
$$;

revoke all on function public.respond_to_shift_swap(uuid, boolean) from public, anon;
grant execute on function public.respond_to_shift_swap(uuid, boolean) to authenticated;

create or replace function public.claim_open_shift_swap(
  p_request_id uuid
)
returns public.shift_swap_requests
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_req public.shift_swap_requests%rowtype;
begin
  if not private.is_active_user() then
    raise exception 'FORBIDDEN: Account non attivo o non autorizzato.'
      using errcode = '42501';
  end if;

  select *
  into v_req
  from public.shift_swap_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'SWAP_REQUEST_NOT_FOUND: Richiesta di cessione inesistente.'
      using errcode = 'P0002';
  end if;

  if v_req.status <> 'open' then
    raise exception 'INVALID_STATE: Questo turno non e piu disponibile in bacheca (stato: %).', v_req.status
      using errcode = 'P0001';
  end if;

  if v_req.requester_id = v_user_id then
    raise exception 'SELF_CLAIM_FORBIDDEN: Non puoi candidarti per rilevare un tuo stesso turno.'
      using errcode = 'P0001';
  end if;

  update public.shift_swap_requests
  set target_employee_id = v_user_id,
      status = 'pending_manager',
      colleague_responded_at = now()
  where id = p_request_id
  returning * into v_req;

  return v_req;
end;
$$;

revoke all on function public.claim_open_shift_swap(uuid) from public, anon;
grant execute on function public.claim_open_shift_swap(uuid) to authenticated;

create or replace function public.review_shift_swap(
  p_request_id uuid,
  p_decision text,
  p_review_note text default null
)
returns public.shift_swap_requests
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_manager_id uuid := (select auth.uid());
  v_note text := nullif(trim(coalesce(p_review_note, '')), '');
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

  if p_decision = 'rejected' and v_note is null then
    raise exception 'REVIEW_NOTE_REQUIRED: Inserire una motivazione per rifiutare il cambio turno.'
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

  if v_req.status <> 'pending_manager' then
    raise exception 'INVALID_STATE: La richiesta deve essere in attesa di revisione manager (stato attuale: %).', v_req.status
      using errcode = 'P0001';
  end if;

  if p_decision = 'rejected' then
    update public.shift_swap_requests
    set status = 'rejected',
        reviewed_by = v_manager_id,
        reviewed_at = now(),
        review_note = v_note
    where id = p_request_id
    returning * into v_req;

    return v_req;
  end if;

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
      reviewed_at = now(),
      review_note = v_note
  where id = p_request_id
  returning * into v_req;

  if v_req.target_shift_id is not null then
    update public.shift_swap_requests
    set status = 'cancelled',
        note = coalesce(note || ' | ', '') || 'Annullata automaticamente per scambio approvato.'
    where shift_id = v_req.target_shift_id
      and status in ('open', 'pending_colleague', 'pending_manager')
      and id <> p_request_id;
  end if;

  set constraints all immediate;

  return v_req;
end;
$$;

revoke all on function public.review_shift_swap(uuid, text, text) from public, anon;
grant execute on function public.review_shift_swap(uuid, text, text) to authenticated;

create or replace function public.review_unavailability(
  p_request_id uuid,
  p_decision text,
  p_review_note text default null
)
returns public.unavailabilities
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_manager_id uuid := (select auth.uid());
  v_note text := nullif(trim(coalesce(p_review_note, '')), '');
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

  if p_decision = 'rejected' and v_note is null then
    raise exception 'REVIEW_NOTE_REQUIRED: Inserire una motivazione per rifiutare la richiesta.'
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

  perform 1
  from public.profiles
  where id = v_row.employee_id
  for update;

  update public.unavailabilities
  set status = p_decision,
      reviewed_by = v_manager_id,
      reviewed_at = now(),
      review_note = v_note
  where id = p_request_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.review_unavailability(uuid, text, text) from public, anon;
grant execute on function public.review_unavailability(uuid, text, text) to authenticated;

create or replace function public.deactivate_employee(
  p_employee_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_manager_id uuid := (select auth.uid());
  v_target public.profiles%rowtype;
  v_other_managers integer;
  v_cancelled_swaps integer;
  v_removed_shifts integer;
  v_rejected_unavail integer;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Solo un manager puo disattivare un dipendente.'
      using errcode = '42501';
  end if;

  select *
  into v_target
  from public.profiles
  where id = p_employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND: Dipendente inesistente.'
      using errcode = 'P0002';
  end if;

  if v_target.app_role = 'manager' and v_target.is_active then
    select count(*)
    into v_other_managers
    from public.profiles
    where app_role = 'manager'
      and is_active = true
      and id <> p_employee_id;

    if v_other_managers = 0 then
      raise exception 'LAST_ACTIVE_MANAGER: Impossibile disattivare l''unico manager attivo rimasto.'
        using errcode = 'P0001';
    end if;
  end if;

  update public.profiles
  set is_active = false
  where id = p_employee_id;

  update public.shift_swap_requests
  set status = 'cancelled',
      note = coalesce(note || ' | ', '') || 'Annullata per disattivazione dipendente.'
  where (requester_id = p_employee_id or target_employee_id = p_employee_id)
    and status in ('open', 'pending_colleague', 'pending_manager');
  get diagnostics v_cancelled_swaps = row_count;

  delete from public.shifts
  where employee_id = p_employee_id
    and starts_at >= now();
  get diagnostics v_removed_shifts = row_count;

  update public.unavailabilities
  set status = 'rejected',
      reviewed_by = v_manager_id,
      reviewed_at = now(),
      review_note = 'Dipendente disattivato'
  where employee_id = p_employee_id
    and status = 'pending';
  get diagnostics v_rejected_unavail = row_count;

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'removed_future_shifts', v_removed_shifts,
    'cancelled_swaps', v_cancelled_swaps,
    'rejected_unavailabilities', v_rejected_unavail
  );
end;
$$;

revoke all on function public.deactivate_employee(uuid) from public, anon;
grant execute on function public.deactivate_employee(uuid) to authenticated;

create or replace function public.copy_previous_week_shifts(
  p_target_week_monday date,
  p_department_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_manager_id uuid := (select auth.uid());
  v_prev_start timestamptz;
  v_prev_end timestamptz;
  v_src record;
  v_new_starts timestamptz;
  v_new_ends timestamptz;
  v_copied integer := 0;
  v_skipped jsonb := '[]'::jsonb;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Solo un manager puo copiare la pianificazione settimanale.'
      using errcode = '42501';
  end if;

  if p_target_week_monday is null or extract(isodow from p_target_week_monday) <> 1 then
    raise exception 'INVALID_WEEK_START: La data target deve essere un lunedi (settimana ISO).'
      using errcode = '22023';
  end if;

  v_prev_start := (p_target_week_monday - 7)::timestamp at time zone 'Europe/Rome';
  v_prev_end := p_target_week_monday::timestamp at time zone 'Europe/Rome';

  for v_src in
    select
      s.employee_id,
      s.starts_at,
      s.ends_at,
      s.role_label,
      s.notes,
      p.full_name
    from public.shifts s
    join public.profiles p on p.id = s.employee_id
    where s.starts_at >= v_prev_start
      and s.starts_at < v_prev_end
      and p.is_active = true
      and (p_department_id is null or p.department_id = p_department_id)
    order by s.starts_at, p.full_name
  loop
    v_new_starts := ((v_src.starts_at at time zone 'Europe/Rome') + interval '7 days') at time zone 'Europe/Rome';
    v_new_ends := ((v_src.ends_at at time zone 'Europe/Rome') + interval '7 days') at time zone 'Europe/Rome';

    begin
      insert into public.shifts (
        employee_id,
        starts_at,
        ends_at,
        role_label,
        notes,
        created_by
      ) values (
        v_src.employee_id,
        v_new_starts,
        v_new_ends,
        v_src.role_label,
        v_src.notes,
        v_manager_id
      );

      set constraints all immediate;
      v_copied := v_copied + 1;
    exception when others then
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object(
          'employee_name', v_src.full_name,
          'starts_at', v_new_starts,
          'reason', sqlerrm
        )
      );
    end;
  end loop;

  return jsonb_build_object(
    'copied_count', v_copied,
    'skipped_count', jsonb_array_length(v_skipped),
    'skipped', v_skipped
  );
end;
$$;

revoke all on function public.copy_previous_week_shifts(date, uuid) from public, anon;
grant execute on function public.copy_previous_week_shifts(date, uuid) to authenticated;
