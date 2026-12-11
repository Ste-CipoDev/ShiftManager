-- =============================================================================
-- ShiftManager — Verifica Invarianti DB (Transazione Rollback)
-- =============================================================================
-- Prerequisito: aver eseguito `schema.sql` e `seed.sql`.
-- Esegue 5 verifiche reali su vincoli PostgreSQL e RPC atomica `review_shift_swap`,
-- terminando con ROLLBACK per lasciare intatti i dati demo.
-- =============================================================================

begin;

do $$
declare
  v_manager_id uuid := '11111111-1111-4111-8111-111111111101';
  v_giulia_id  uuid := '11111111-1111-4111-8111-111111111102';
  v_sara_id    uuid := '11111111-1111-4111-8111-111111111104';
  v_swap_id    uuid := '44444444-4444-4444-8444-444444444401';
  v_monday     date := date_trunc('week', (now() at time zone 'Europe/Rome'))::date;
  v_caught     boolean;
  v_owner_thu  uuid;
begin
  -- Forza valutazione immediata dei vincoli nei test negativi
  set constraints all immediate;

  -- Test 1: Divieto sovrapposizione turni sullo stesso dipendente (SQLSTATE 23P01)
  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_giulia_id,
      (v_monday + time '12:00') at time zone 'Europe/Rome',
      (v_monday + time '18:00') at time zone 'Europe/Rome',
      'Cassa'
    );
  exception when exclusion_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'TEST 1 FALLITO: turno sovrapposto non bloccato.';
  end if;

  -- Test 2: Riposo minimo < 11 ore (lunedi finisce alle 16:00, martedi turno test alle 02:00 = 10h)
  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_giulia_id,
      ((v_monday + 1) + time '02:00') at time zone 'Europe/Rome',
      ((v_monday + 1) + time '07:00') at time zone 'Europe/Rome',
      'Cassa'
    );
  exception when others then
    if sqlerrm like '%REST_PERIOD_VIOLATION%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 2 FALLITO: violazione riposo 11h non bloccata.';
  end if;

  -- Test 3: Tetto massimo settimanale > 48 ore (Sara ha 32h -> +9h sab/dom? Aggiungiamo 9h gio + 8h dom = 49h)
  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_sara_id,
      ((v_monday + 3) + time '08:00') at time zone 'Europe/Rome',
      ((v_monday + 3) + time '17:00') at time zone 'Europe/Rome',
      'Sala'
    );
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_sara_id,
      ((v_monday + 6) + time '10:00') at time zone 'Europe/Rome',
      ((v_monday + 6) + time '18:00') at time zone 'Europe/Rome',
      'Sala'
    );
  exception when others then
    if sqlerrm like '%WEEKLY_HOURS_EXCEEDED%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 3 FALLITO: superamento tetto 48h settimanali non bloccato.';
  end if;

  -- Test 4: Conflitto con indisponibilita approvata (Giulia ha permesso approvato su mercoledi)
  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_giulia_id,
      ((v_monday + 2) + time '09:00') at time zone 'Europe/Rome',
      ((v_monday + 2) + time '15:00') at time zone 'Europe/Rome',
      'Cassa'
    );
  exception when others then
    if sqlerrm like '%UNAVAILABILITY_CONFLICT%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 4 FALLITO: turno su giorno di ferie/permesso approvato non bloccato.';
  end if;

  -- Test 5: Scambio turno 1:1 atomico via RPC review_shift_swap come Manager autenticato
  -- Ripristina modalita deferred per simulare correttamente una transazione PostgREST
  set constraints all deferred;
  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  perform public.review_shift_swap(v_swap_id, 'approved');

  select employee_id into v_owner_thu
  from public.shifts
  where id = '22222222-2222-4222-8222-222222222203';

  if v_owner_thu <> '11111111-1111-4111-8111-111111111103' then
    raise exception 'TEST 5 FALLITO: scambio atomico non ha trasferito il turno a Luca.';
  end if;

  raise notice 'TUTTI I 5 TEST INVARIANTI SUPERATI CON SUCCESSO.';
end $$;

rollback;
