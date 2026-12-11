-- =============================================================================
-- ShiftManager — Migrazione v2.1: Zero SECURITY DEFINER in public
-- =============================================================================
-- Sostituisce `get_team_directory()` con la tabella read-only `public.team_directory`
-- sincronizzata via trigger `private.sync_team_directory()`, e converte le RPC
-- `respond_to_shift_swap` e `claim_open_shift_swap` a `SECURITY INVOKER` con
-- policy RLS dedicata + trigger `private.guard_swap_update()`.
-- =============================================================================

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

alter table public.team_directory enable row level security;

revoke all on public.team_directory from anon, authenticated;
grant select on public.team_directory to authenticated;

drop policy if exists team_directory_select_active on public.team_directory;
create policy team_directory_select_active
  on public.team_directory for select
  to authenticated
  using ((select private.is_active_user()));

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

insert into public.team_directory (id, full_name, job_role, department_id, app_role, is_active)
select p.id, p.full_name, p.job_role, p.department_id, p.app_role, p.is_active
from public.profiles p
on conflict (id) do update
set full_name = excluded.full_name,
    job_role = excluded.job_role,
    department_id = excluded.department_id,
    app_role = excluded.app_role,
    is_active = excluded.is_active;

drop function if exists public.get_team_directory();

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

drop trigger if exists trg_guard_swap_update on public.shift_swap_requests;
create trigger trg_guard_swap_update
  before update on public.shift_swap_requests
  for each row execute function private.guard_swap_update();

drop policy if exists swap_update_cancel_own_or_manager on public.shift_swap_requests;
drop policy if exists swap_update_participants_or_manager on public.shift_swap_requests;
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
