-- =============================================================================
-- ShiftManager — Dataset Demo & Studio (Idempotente)
-- =============================================================================
-- ATTENZIONE: esclusivamente per ambienti demo/didattici.
-- Credenziali demo create:
--   Manager:    manager@shiftmanager.demo / DemoManager123!
--   Dipendente: giulia@shiftmanager.demo  / DemoStaff123!
--   Dipendente: luca@shiftmanager.demo    / DemoStaff123!
--   Dipendente: sara@shiftmanager.demo    / DemoStaff123!
-- =============================================================================

do $$
declare
  v_manager_id uuid := '11111111-1111-4111-8111-111111111101';
  v_giulia_id  uuid := '11111111-1111-4111-8111-111111111102';
  v_luca_id    uuid := '11111111-1111-4111-8111-111111111103';
  v_sara_id    uuid := '11111111-1111-4111-8111-111111111104';

  v_shift_giulia_thu uuid := '22222222-2222-4222-8222-222222222203';
  v_shift_luca_thu   uuid := '22222222-2222-4222-8222-222222222207';

  v_monday date := date_trunc('week', (now() at time zone 'Europe/Rome'))::date;
  v_user record;
  v_pwd_hash text;
begin
  -- 1. Creazione utenti demo in auth.users + auth.identities (se assenti)
  for v_user in
    select *
    from (
      values
        (v_manager_id, 'manager@shiftmanager.demo', 'Marco Rossi',    'DemoManager123!'),
        (v_giulia_id,  'giulia@shiftmanager.demo',  'Giulia Bianchi', 'DemoStaff123!'),
        (v_luca_id,    'luca@shiftmanager.demo',    'Luca Verdi',     'DemoStaff123!'),
        (v_sara_id,    'sara@shiftmanager.demo',    'Sara Neri',      'DemoStaff123!')
    ) as t(id, email, full_name, raw_password)
  loop
    if not exists (select 1 from auth.users where id = v_user.id or email = v_user.email) then
      v_pwd_hash := extensions.crypt(v_user.raw_password, extensions.gen_salt('bf'));

      insert into auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at,
        confirmation_token,
        email_change,
        email_change_token_new,
        recovery_token
      ) values (
        '00000000-0000-0000-0000-000000000000',
        v_user.id,
        'authenticated',
        'authenticated',
        v_user.email,
        v_pwd_hash,
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('full_name', v_user.full_name),
        now(),
        now(),
        '',
        '',
        '',
        ''
      );

      insert into auth.identities (
        id,
        user_id,
        identity_data,
        provider,
        provider_id,
        last_sign_in_at,
        created_at,
        updated_at
      ) values (
        gen_random_uuid(),
        v_user.id,
        jsonb_build_object(
          'sub', v_user.id::text,
          'email', v_user.email,
          'email_verified', true,
          'phone_verified', false
        ),
        'email',
        v_user.id::text,
        now(),
        now(),
        now()
      );
    end if;
  end loop;

  -- 2. Promozione manager e aggiornamento ruoli operativi su public.profiles
  update public.profiles
  set app_role = 'manager',
      job_role = 'Responsabile Turni',
      full_name = 'Marco Rossi'
  where id = v_manager_id;

  update public.profiles
  set job_role = 'Cassiera',
      full_name = 'Giulia Bianchi'
  where id = v_giulia_id;

  update public.profiles
  set job_role = 'Magazziniere',
      full_name = 'Luca Verdi'
  where id = v_luca_id;

  update public.profiles
  set job_role = 'Addetta Sala',
      full_name = 'Sara Neri'
  where id = v_sara_id;

  -- 3. Indisponibilita demo (mercoledi approvato su giorno libero di Giulia + domenica pending di Sara)
  insert into public.unavailabilities (id, employee_id, start_date, end_date, kind, reason, status, reviewed_by, reviewed_at)
  values
    (
      '33333333-3333-4333-8333-333333333301',
      v_giulia_id,
      v_monday + 2,
      v_monday + 2,
      'permesso',
      'Visita medica mattutina',
      'approved',
      v_manager_id,
      now()
    ),
    (
      '33333333-3333-4333-8333-333333333302',
      v_sara_id,
      v_monday + 6,
      v_monday + 6,
      'ferie',
      'Giorno di riposo familiare',
      'pending',
      null,
      null
    )
  on conflict (id) do nothing;

  -- 4. Turni settimana corrente (rispettando riposo >= 11h, <= 48h/settimana, no overlap)
  insert into public.shifts (id, employee_id, starts_at, ends_at, role_label, notes, created_by)
  values
    -- Giulia Bianchi (32h)
    ('22222222-2222-4222-8222-222222222201', v_giulia_id, (v_monday + time '08:00') at time zone 'Europe/Rome', (v_monday + time '16:00') at time zone 'Europe/Rome', 'Cassa', 'Apertura cassa principale', v_manager_id),
    ('22222222-2222-4222-8222-222222222202', v_giulia_id, ((v_monday + 1) + time '08:00') at time zone 'Europe/Rome', ((v_monday + 1) + time '16:00') at time zone 'Europe/Rome', 'Cassa', null, v_manager_id),
    (v_shift_giulia_thu,                     v_giulia_id, ((v_monday + 3) + time '14:00') at time zone 'Europe/Rome', ((v_monday + 3) + time '22:00') at time zone 'Europe/Rome', 'Cassa', 'Turno pomeridiano', v_manager_id),
    ('22222222-2222-4222-8222-222222222204', v_giulia_id, ((v_monday + 4) + time '14:00') at time zone 'Europe/Rome', ((v_monday + 4) + time '22:00') at time zone 'Europe/Rome', 'Cassa', 'Chiusura cassa', v_manager_id),

    -- Luca Verdi (32h)
    ('22222222-2222-4222-8222-222222222205', v_luca_id, (v_monday + time '14:00') at time zone 'Europe/Rome', (v_monday + time '22:00') at time zone 'Europe/Rome', 'Magazzino', 'Scarico merci', v_manager_id),
    ('22222222-2222-4222-8222-222222222206', v_luca_id, ((v_monday + 1) + time '14:00') at time zone 'Europe/Rome', ((v_monday + 1) + time '22:00') at time zone 'Europe/Rome', 'Magazzino', null, v_manager_id),
    (v_shift_luca_thu,                       v_luca_id, ((v_monday + 3) + time '10:00') at time zone 'Europe/Rome', ((v_monday + 3) + time '18:00') at time zone 'Europe/Rome', 'Magazzino', 'Inventario settimanale', v_manager_id),
    ('22222222-2222-4222-8222-222222222208', v_luca_id, ((v_monday + 5) + time '08:00') at time zone 'Europe/Rome', ((v_monday + 5) + time '16:00') at time zone 'Europe/Rome', 'Magazzino', 'Copertura sabato', v_manager_id),

    -- Sara Neri (32h)
    ('22222222-2222-4222-8222-222222222209', v_sara_id, ((v_monday + 1) + time '08:00') at time zone 'Europe/Rome', ((v_monday + 1) + time '16:00') at time zone 'Europe/Rome', 'Sala', null, v_manager_id),
    ('22222222-2222-4222-8222-222222222210', v_sara_id, ((v_monday + 2) + time '08:00') at time zone 'Europe/Rome', ((v_monday + 2) + time '16:00') at time zone 'Europe/Rome', 'Sala', 'Copertura mercoledi', v_manager_id),
    ('22222222-2222-4222-8222-222222222211', v_sara_id, ((v_monday + 4) + time '08:00') at time zone 'Europe/Rome', ((v_monday + 4) + time '16:00') at time zone 'Europe/Rome', 'Sala', null, v_manager_id),
    ('22222222-2222-4222-8222-222222222212', v_sara_id, ((v_monday + 5) + time '14:00') at time zone 'Europe/Rome', ((v_monday + 5) + time '22:00') at time zone 'Europe/Rome', 'Sala', 'Servizio sabato sera', v_manager_id)
  on conflict (id) do nothing;

  -- 5. Richiesta di cambio turno 1:1 pending (Giulia <-> Luca sul giovedi)
  if exists (select 1 from public.shifts where id = v_shift_giulia_thu and employee_id = v_giulia_id)
     and exists (select 1 from public.shifts where id = v_shift_luca_thu and employee_id = v_luca_id) then
    insert into public.shift_swap_requests (
      id,
      shift_id,
      requester_id,
      target_employee_id,
      target_shift_id,
      note,
      status
    ) values (
      '44444444-4444-4444-8444-444444444401',
      v_shift_giulia_thu,
      v_giulia_id,
      v_luca_id,
      v_shift_luca_thu,
      'Scambio turno di giovedi per impegno familiare serale',
      'pending'
    )
    on conflict (id) do nothing;
  end if;
end $$;
