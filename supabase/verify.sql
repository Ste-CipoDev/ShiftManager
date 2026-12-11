-- =============================================================================
-- ShiftManager — Verifica Invarianti DB & RLS v2 (10 Test in Rollback)
-- =============================================================================
-- Prerequisito: aver eseguito `schema.sql` (o migrazione v2) e `seed.sql`.
-- Termina con ROLLBACK per lasciare intatti i dati demo.
-- =============================================================================

begin;

do $$
declare
  v_manager_id uuid := '11111111-1111-4111-8111-111111111101';
  v_giulia_id  uuid := '11111111-1111-4111-8111-111111111102';
  v_luca_id    uuid := '11111111-1111-4111-8111-111111111103';
  v_sara_id    uuid := '11111111-1111-4111-8111-111111111104';
  v_nuovo_id   uuid := '11111111-1111-4111-8111-111111111105';

  v_swap_1to1  uuid := '44444444-4444-4444-8444-444444444401';
  v_swap_2step uuid := '44444444-4444-4444-8444-444444444402';
  v_swap_open  uuid := '44444444-4444-4444-8444-444444444403';
  v_unavail_sara uuid := '33333333-3333-4333-8333-333333333302';

  v_monday     date := date_trunc('week', (now() at time zone 'Europe/Rome'))::date;
  v_caught     boolean;
  v_owner_thu  uuid;
  v_count      integer;
  v_res        jsonb;
  v_swap_row   public.shift_swap_requests%rowtype;
begin
  set constraints all immediate;

  -- Test 1: Divieto sovrapposizione turni sullo stesso dipendente (23P01)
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

  -- Test 2: Riposo minimo < 11 ore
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

  -- Test 3: Tetto massimo settimanale > max_weekly_hours (Sara ha 24h, max 36h -> +8h gio +8h dom = 40h > 36h)
  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_sara_id,
      ((v_monday + 3) + time '08:00') at time zone 'Europe/Rome',
      ((v_monday + 3) + time '16:00') at time zone 'Europe/Rome',
      'Sala'
    );
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_sara_id,
      ((v_monday + 6) + time '08:00') at time zone 'Europe/Rome',
      ((v_monday + 6) + time '16:00') at time zone 'Europe/Rome',
      'Sala'
    );
  exception when others then
    if sqlerrm like '%WEEKLY_HOURS_EXCEEDED%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 3 FALLITO: superamento tetto max_weekly_hours non bloccato.';
  end if;

  -- Test 4: Permesso orario approvato (09:00-12:00 mercoledi Giulia):
  --   a) 10:00-14:00 deve essere bloccato; b) 14:00-22:00 nello stesso giorno deve essere consentito
  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (
      v_giulia_id,
      ((v_monday + 2) + time '10:00') at time zone 'Europe/Rome',
      ((v_monday + 2) + time '14:00') at time zone 'Europe/Rome',
      'Cassa'
    );
  exception when others then
    if sqlerrm like '%UNAVAILABILITY_CONFLICT%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 4a FALLITO: turno sovrapposto a permesso orario non bloccato.';
  end if;

  insert into public.shifts (id, employee_id, starts_at, ends_at, role_label)
  values (
    '22222222-2222-4222-8222-222222222299',
    v_giulia_id,
    ((v_monday + 2) + time '14:00') at time zone 'Europe/Rome',
    ((v_monday + 2) + time '22:00') at time zone 'Europe/Rome',
    'Cassa'
  );
  delete from public.shifts where id = '22222222-2222-4222-8222-222222222299';

  -- Test 5: Richiesta ferie sovrapposta (UNAVAILABILITY_OVERLAP) + rifiuto senza nota bloccato
  v_caught := false;
  begin
    insert into public.unavailabilities (employee_id, start_date, end_date, kind, status)
    values (v_sara_id, v_monday + 6, v_monday + 6, 'indisponibilita', 'pending');
  exception when others then
    if sqlerrm like '%UNAVAILABILITY_OVERLAP%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 5a FALLITO: richiesta sovrapposta non bloccata.';
  end if;

  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  v_caught := false;
  begin
    perform public.review_unavailability(v_unavail_sara, 'rejected', '   ');
  exception when others then
    if sqlerrm like '%REVIEW_NOTE_REQUIRED%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 5b FALLITO: rifiuto senza motivazione consentito.';
  end if;

  -- Test 6: Flusso 2-step (Luca accetta cessione -> Manager approva) + Scambio 1:1 atomico
  set constraints all deferred;
  perform set_config('request.jwt.claim.sub', v_luca_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_luca_id::text, 'role', 'authenticated')::text, true);

  v_swap_row := public.respond_to_shift_swap(v_swap_2step, true);
  if v_swap_row.status <> 'pending_manager' then
    raise exception 'TEST 6a FALLITO: stato dopo risposta collega = %', v_swap_row.status;
  end if;

  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);

  perform public.review_shift_swap(v_swap_2step, 'approved');
  set constraints all deferred;
  perform public.review_shift_swap(v_swap_1to1, 'approved');

  select employee_id into v_owner_thu
  from public.shifts
  where id = '22222222-2222-4222-8222-222222222203';

  if v_owner_thu <> v_luca_id then
    raise exception 'TEST 6b FALLITO: scambio 1:1 atomico non ha trasferito il turno a Luca.';
  end if;

  -- Test 7: Bacheca cessione aperta (claim_open_shift_swap) + secondo claim bloccato
  perform set_config('request.jwt.claim.sub', v_sara_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_sara_id::text, 'role', 'authenticated')::text, true);

  v_swap_row := public.claim_open_shift_swap(v_swap_open);
  if v_swap_row.status <> 'pending_manager' or v_swap_row.target_employee_id <> v_sara_id then
    raise exception 'TEST 7a FALLITO: claim aperto non aggiornato correttamente.';
  end if;

  perform set_config('request.jwt.claim.sub', v_giulia_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_giulia_id::text, 'role', 'authenticated')::text, true);
  v_caught := false;
  begin
    perform public.claim_open_shift_swap(v_swap_open);
  exception when others then
    if sqlerrm like '%INVALID_STATE%' or sqlerrm like '%SWAP_REQUEST_NOT_FOUND%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 7b FALLITO: doppio claim su bacheca aperta non bloccato.';
  end if;

  -- Test 8: Disattivazione atomica (elimina solo turni futuri, preserva storico, blocca ultimo manager)
  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);

  v_res := public.deactivate_employee(v_sara_id);
  if (v_res->>'removed_future_shifts')::integer < 1 then
    raise exception 'TEST 8a FALLITO: turni futuri di Sara non rimossi (%).', v_res;
  end if;

  if not exists (select 1 from public.shifts where id = '22222222-2222-4222-8222-222222222213') then
    raise exception 'TEST 8b FALLITO: storico passato di Sara eliminato erroneamente.';
  end if;

  v_caught := false;
  begin
    perform public.deactivate_employee(v_manager_id);
  exception when others then
    if sqlerrm like '%LAST_ACTIVE_MANAGER%' then
      v_caught := true;
    end if;
  end;
  if not v_caught then
    raise exception 'TEST 8c FALLITO: disattivazione ultimo manager consentita.';
  end if;

  -- Test 9: Test negativi RLS Dipendente attivo (Giulia)
  perform set_config('request.jwt.claim.sub', v_giulia_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_giulia_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.profiles;
  if v_count <> 1 then
    raise exception 'TEST 9a FALLITO: un dipendente vede % profili invece del solo proprio.', v_count;
  end if;

  v_caught := false;
  begin
    insert into public.shifts (employee_id, starts_at, ends_at, role_label)
    values (v_giulia_id, now() + interval '10 days', now() + interval '10 days 4 hours', 'Cassa');
  exception when insufficient_privilege then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'TEST 9b FALLITO: dipendente ha potuto inserire un turno.';
  end if;

  v_caught := false;
  begin
    update public.profiles set app_role = 'manager' where id = v_giulia_id;
  exception when insufficient_privilege then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'TEST 9c FALLITO: dipendente ha potuto escalare app_role.';
  end if;

  select count(*) into v_count from public.team_directory;
  if v_count < 4 then
    raise exception 'TEST 9d FALLITO: team_directory non ha restituito il team (%).', v_count;
  end if;

  -- Test 10: Test negativo RLS utente in attesa (is_active = false, Davide Conti)
  perform set_config('request.jwt.claim.sub', v_nuovo_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_nuovo_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.profiles;
  if v_count <> 1 then
    raise exception 'TEST 10a FALLITO: utente in attesa vede % profili.', v_count;
  end if;

  select count(*) into v_count from public.shifts;
  if v_count <> 0 then
    raise exception 'TEST 10b FALLITO: utente in attesa vede % turni (atteso 0).', v_count;
  end if;

  select count(*) into v_count from public.team_directory;
  if v_count <> 0 then
    raise exception 'TEST 10c FALLITO: utente in attesa vede % righe in team_directory (atteso 0).', v_count;
  end if;

  raise notice 'TUTTI I 10 TEST INVARIANTI E RLS SUPERATI CON SUCCESSO.';
end $$;

rollback;
