# PRD: ShiftManager

Data: 2026-12-11
Stato: confermato

> **Razionale operativo**
> - **Contesto:** Portare **ShiftManager** a standard di prodotto operativo reale (desktop e mobile) e, al contempo, renderlo un repository di riferimento didattico e divulgativo secondo i principi `cipo-dev`.
> - **Assunzioni chiave:** Architettura client-to-Supabase diretta (`React + TypeScript + Vite` su **Vercel** → **Supabase Cloud** `eu-central-1`, PostgreSQL 17), zero backend custom intermedio, igiene rigorosa di OneDrive (`node_modules/` e `dist/` esclusi e mai lasciati nella cartella sincronizzata).
> - **Trade-off principali:**
>   1. **Invarianti nel Database invece di un backend custom:** elimina boilerplate infrastrutturale e consente la replica gratuita da parte di studenti, spostando in PostgreSQL (GIST exclusion, trigger differibili, RLS, RPC ACID) l'autorità assoluta sui dati.
>   2. **Sign-Up autonomo `in attesa` (`is_active = false`) invece di inviti email server-side:** evita di introdurre Edge Functions con `service_role` in v1 mantenendo comunque chiuso il perimetro dati via RLS fino all'abilitazione del Manager.
>   3. **Refresh deterministico + pull-to-refresh invece di WebSocket/SignalR:** coerenza con il perimetro MVP (real-time fuori scope) evitando complessità accidentale su uno strumento di pianificazione settimanale.

---

## 1. Prodotto

### Visione e obiettivi
**ShiftManager** è un'applicazione web per la gestione operativa dei turni di lavoro di un team distribuito su più reparti. Risponde a due obiettivi complementari tenuti rigorosamente separati:
- **Prodotto operativo:** strumento quotidiano, affidabile e immediato per Manager (pianificazione settimanale, anagrafiche, revisione richieste) e Dipendenti (consultazione turni su smartphone, ferie/permessi/indisponibilità, scambi e cessioni turno).
- **Repository didattico (`cipo-dev`):** dimostrazione concreta di software pragmatico senza over-engineering, dove l'interfaccia operativa rimane pulita da elementi didattici mentre codice, test SQL e documentazione mostrano chiaramente architettura, sicurezza RLS, vincoli DB e gestione errori.

### Target e problemi risolti rispetto a Excel
- **Target:** PMI, attività retail/ristorazione/logistica e team operativi multi-reparto composti da uno o più Manager e collaboratori full-time/part-time, anche non esperti di tecnologia; secondariamente sviluppatori e studenti in ambito formativo.
- **Problemi risolti rispetto a fogli Excel/chat:**
  - Prevenzione automatica e non aggirabile di sovrapposizioni orarie, riposi insufficienti e superamenti del monte ore.
  - Eliminazione di richieste ferie e cambi turno persi su WhatsApp o approvati senza controllo dei vincoli.
  - Vista unificata in tempo di consultazione su copertura per reparto, ore contrattuali vs assegnate e storico richieste.

### Principi progettuali
1. **Database come autorità:** il frontend valida per UX, ma PostgreSQL garantisce gli invarianti e i permessi indipendentemente dal client.
2. **Semplicità lineare:** nessuna astrazione prematura, nessuna libreria ridondante, stato esplicito.
3. **Separazione dei ruoli:** esperienza desktop-first operativa per la matrice Manager (usabile anche su mobile in vista giornaliera) ed esperienza mobile-first immediata per il Dipendente.

---

## 2. Utenti e autorizzazioni

### Ruoli applicativi
- **Manager (`app_role = 'manager'`):** possono coesistere più Manager con pari poteri sull'intera organizzazione e su tutti i reparti. Non è consentito disattivare l'ultimo Manager attivo.
- **Dipendente (`app_role = 'employee'`):** accesso limitato ai propri dati, alla pianificazione del team in sola lettura (solo se attivo), alle proprie richieste e alla bacheca cessioni aperte.

### Ciclo di vita e onboarding degli account
1. **Registrazione autonoma (Sign-Up):** l'utente si registra con email, password e nome completo; il trigger `private.handle_new_user()` crea il profilo forzando `app_role = 'employee'` e `is_active = false` (`in attesa`), ignorando eventuali metadati client modificabili.
2. **Stato `in attesa` (`is_active = false`):** l'utente autenticato visualizza esclusivamente una schermata dedicata di attesa attivazione. Tutte le query su turni, reparti, richieste e directory team sono bloccate lato RLS e RPC (`private.is_active_user()`).
3. **Attivazione Manager:** un Manager assegna reparto, ruolo operativo principale, monte ore contrattuale (`contract_weekly_hours`), tetto massimo settimanale (`max_weekly_hours`), riposo minimo (`min_rest_hours`) ed imposta `is_active = true`.
4. **Disattivazione dipendente (`deactivate_employee`):** azione atomica via RPC che imposta `is_active = false`, elimina i **soli turni futuri** (`starts_at >= now()`), annulla le richieste di cambio turno aperte, rifiuta le richieste di ferie/permessi `pending` e **preserva integralmente** lo storico dei turni passati.

- **Privacy RLS:** `profiles` leggibile solo dal diretto interessato e dai Manager; directory colleghi sicura (`public.team_directory`, tabella read-only sincronizzata da trigger) che espone ai colleghi attivi **solo** `id`, `full_name`, `job_role`, `department_id`, `app_role` e `is_active` (mai `email` né soglie contrattuali).

### Matrice permessi (garantita da RLS + `private.is_manager()` / `private.is_active_user()`)

| Risorsa / Operazione | Utente `in attesa` (`is_active = false`) | Dipendente attivo | Manager attivo |
|---|---|---|---|
| Proprio profilo (`profiles`) | Solo lettura e modifica `full_name` | Solo lettura e modifica `full_name` | Lettura e gestione completa team |
| Directory colleghi (`team_directory`) | Negata (`0` righe) | Solo lettura `id, full_name, job_role, department_id, app_role, is_active` (no email, no soglie) | Lettura completa (sincronizzata da `profiles`) |
| Reparti & Ruoli operativi | Negati | Solo lettura | CRUD completo |
| Turni (`shifts`) | Negati (`0` righe) | Solo lettura griglia team | CRUD completo + copia settimana |
| Ferie / Permessi / Indisponibilità | Negati | Lettura propri, insert/modifica/elimina `pending` | Lettura tutto, revisione atomica via RPC |
| Cambi turno (`shift_swap_requests`) | Negati | Propri + ricevuti + bacheca `open`; insert/annulla/risposta/claim | Tutto + approvazione/rifiuto atomico via RPC |

---

## 3. Funzionalità (MVP v1)

### A. Organizzazione, Reparti e Anagrafica
- Gestione catalogo **Reparti** (`departments`, es. Cassa & Front-Office, Sala, Magazzino) e **Ruoli operativi** (`operational_roles`) da parte del Manager.
- Scheda dipendente con doppia soglia ore:
  - `contract_weekly_hours` (es. `20h` part-time, `40h` full-time): riferimento per badge di carico/straordinario in griglia.
  - `max_weekly_hours` (`<= 48.00`): limite rigido invalicabile in PostgreSQL.
  - `min_rest_hours` (`>= 11.00`): riposo consecutivo minimo tra turni adiacenti.

### B. Pianificazione Settimanale (Manager)
- Griglia settimanale **ISO Lunedì–Domenica (`Europe/Rome`)**, filtrabile per reparto e dipendente, con indicatore ore assegnate / contrattuali / limite massimo e evidenza visiva di ferie/permessi approvati.
- Creazione rapida con **click diretto su cella `(Dipendente × Giorno)`** (precompila dipendente e data), modifica/eliminazione con click sul turno esistente.
- **Preset orari rapidi** nel form turno (`Mattina 08:00–16:00`, `Pomeriggio 14:00–22:00`, `Notte 22:00–06:00`, `Personalizzato`) senza tabelle extra nel DB.
- **Ruolo operativo opzionale sul turno:** selezionabile dal catalogo oppure lasciato generico (`role_label = null`).
- **Copia settimana precedente (`copy_previous_week_shifts`):** duplica i turni della settimana precedente traslandoli di +7 giorni in `Europe/Rome` (DST-safe), saltando singolarmente i turni che violano vincoli DB e restituendo un riepilogo dettagliato di turni copiati ed esclusi.

### C. Ferie, Permessi e Indisponibilità
- **Ferie (`ferie`) e Indisponibilità (`indisponibilita`):** sempre a giornate intere (`start_date`, `end_date` come `DATE` pure).
- **Permessi (`permesso`):** su singola giornata (`start_date = end_date`) a giornata intera oppure con **fascia oraria opzionale** (`start_time`, `end_time` come `TIME`).
- Il dipendente può modificare o annullare le proprie richieste finché sono in stato `pending`.
- Revisione Manager tramite RPC `review_unavailability`: richiede **`review_note` obbligatoria** in caso di rifiuto.

### D. Cessioni e Scambi Turno (Flusso a 2 Step + Bacheca Aperta)
1. **Scambio 1:1 o Cessione mirata:** il dipendente propone lo scambio/cessione verso un collega attivo (`status = 'pending_colleague'`). Il collega riceve la richiesta e risponde tramite `respond_to_shift_swap`: se rifiuta passa a `declined_by_colleague`; se accetta passa a `pending_manager`.
2. **Cessione aperta ("Turno disponibile"):** il dipendente pubblica un proprio turno senza destinatario (`status = 'open'`, `target_employee_id = null`). Il primo collega attivo che si candida via `claim_open_shift_swap` (`FOR UPDATE`) blocca la proposta portandola a `pending_manager`.
3. **Revisione finale del Manager (`review_shift_swap`):** solo richieste in `pending_manager` possono essere approvate o rifiutate (`review_note` obbligatoria sul rifiuto). Finché pendente o aperta, i turni originali restano invariati e il richiedente può annullare la proposta (`cancelled`). Su violazione di vincoli DB in approvazione, il rollback lascia la richiesta in `pending_manager` mostrando il motivo esatto al Manager.

---

## 4. Regole di dominio e nota normativa

### Invarianti tecnici implementati nel Database
1. **Nessuna sovrapposizione (`shifts_no_overlap_excl`):** `EXCLUDE USING gist (employee_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) DEFERRABLE INITIALLY DEFERRED`.
2. **Durata massima singolo turno (`shifts_max_duration`):** `ends_at - starts_at <= interval '13 hours'`.
3. **Riposo minimo consecutivo (`validate_shift_rules`):** almeno `profiles.min_rest_hours` (default `11.00`, minimo ammesso `11.00`) tra `ends_at` del turno precedente e `starts_at` del nuovo turno, e tra `ends_at` del nuovo turno e `starts_at` del successivo.
4. **Monte ore settimanale (`validate_shift_rules`):** somma delle durate dei turni nella settimana ISO Lunedì–Domenica (`Europe/Rome`) `<= profiles.max_weekly_hours` (massimo `48.00`). **Convenzione turni notturni:** un turno a cavallo di mezzanotte è interamente contabilizzato nella settimana ISO in cui cade `starts_at`.
5. **Coerenza bidirezionale indisponibilità/permessi:** impossibile assegnare/scambiare un turno che interseca ferie/indisponibilità approvate (giornata intera o fascia oraria `TIME` per i permessi), e impossibile approvare ferie/permessi in conflitto con turni già assegnati; vietate richieste sovrapposte (`pending`/`approved`) sullo stesso dipendente.
6. **Atomicità scambi (`review_shift_swap`):** lock ordinato per UUID (`ORDER BY id FOR UPDATE`) su profili e turni, verifica di integrità dello stato, aggiornamento in un singolo `UPDATE` e validazione immediata finale (`SET CONSTRAINTS ALL IMMEDIATE`).

### Mappatura errori di business DB → UI
- `23P01` (`exclusion_violation`): turno sovrapposto a un altro turno già assegnato.
- `REST_PERIOD_VIOLATION`: riposo minimo consecutivo insufficiente rispetto al turno adiacente.
- `WEEKLY_HOURS_EXCEEDED`: superamento del limite massimo settimanale configurato.
- `UNAVAILABILITY_CONFLICT`: conflitto con ferie, indisponibilità o permesso orario approvato.
- `SHIFTS_EXIST_IN_PERIOD`: presenti turni assegnati nella data/fascia del permesso o delle ferie.
- `UNAVAILABILITY_OVERLAP`: esiste già una richiesta pendente o approvata nelle stesse date/ore.
- `REVIEW_NOTE_REQUIRED`: motivazione obbligatoria per rifiutare una richiesta.
- `LAST_ACTIVE_MANAGER`: impossibile disattivare l'unico Manager attivo rimasto.
- `STALE_SWAP_REQUEST` / `INVALID_STATE`: la richiesta o il turno sottostante è già stato modificato da un'altra operazione.

### Nota normativa (D.Lgs. 66/2003)
Le soglie predefinite (`11 ore` di riposo consecutivo, `48 ore` massime settimanali incluso straordinario, `13 ore` max per singolo turno) si ispirano alle soglie generali del **D.Lgs. 66/2003** ma **non costituiscono certificazione automatica di conformità legale**. L'effettiva conformità aziendale dipende da CCNL applicabile, periodi di riferimento multi-settimanali per la media delle 48 ore, lavoro notturno, pause intermedie e deroghe settoriali specifiche che richiedono verifica giuslavoristica dedicata.

---

## 5. UX/UI e Design System (`Obsidian Ops`)

### Identità visiva
- **Tema predefinito:** scuro operativo ad alto contrasto (`Obsidian Ops`): superfici stratificate (`#0B0F14` base, `#11161D` pannelli, `#171E27` elementi elevati), bordi nitidi `1px` (`#242E3B`), testo primario ad alta leggibilità (`#E6EDF5`), accento operativo ciano-ardesia sobrio, indicatori semantici calibrati (verde conferma, ambra attenzione/pending, rosso conflitto/rifiuto), **zero emoji**, **cifre tabellari** (`tabular-nums`) su orari e ore.
- **Iconografia:** esclusivamente icone vettoriali uniformi (`lucide-react`).

### Mappa schermate e flussi
- **Auth & Gate:** Login, Sign-Up, Recupero password; schermata dedicata per utenti `in attesa` (`is_active = false`).
- **Esperienza Manager (Desktop-first + vista giornaliera mobile):**
  1. **Pianificazione:** barra filtri (settimana ISO con navigazione avanti/indietro/oggi, filtro reparto, pulsante *"Copia settimana precedente"*), matrice desktop `Dipendenti × 7 giorni` con colonna riepilogo ore (`assegnate / contrattuali / max`) e pannello mobile per giorno; modale turno con preset rapidi e mappatura errori DB chiara.
  2. **Richieste & Revisioni:** badge contatore pendenti, due sotto-viste pulite (*Ferie & Permessi*, *Cambi & Cessioni* in `pending_manager` + storico esiti) con azione Approva / Rifiuta (`review_note` obbligatoria).
  3. **Team & Organizzazione:** gestione dipendenti (attivazione utenti in attesa, reparto, ruolo, soglie ore, disattivazione sicura con anteprima impatti) + catalogo Reparti e Ruoli operativi.
- **Esperienza Dipendente (Mobile-first):**
  1. **I miei turni (Home):** card prossimo turno in evidenza, monte ore settimanale (`assegnate / contratto`), agenda settimanale personale a card con azioni rapide (*Proponi scambio*, *Cedi al team*), riepilogo esiti recenti con eventuale `review_note` del Manager.
  2. **Pianificazione team:** griglia settimanale di team in sola lettura filtrabile per reparto.
  3. **Richieste & Bacheca:** invio/modifica/annullamento ferie, permessi (anche orari) e indisponibilità; risposte a scambi ricevuti (`Accetta` / `Rifiuta`) e bacheca cessioni `open` (*Prendi turno*).

### Strategia aggiornamento dati (no real-time) e mobile ergonomics
- Refresh automatico all'apertura della vista, al ritorno visibile sulla tab (`visibilitychange`), dopo ogni mutazione completata, tramite pulsante manuale *"Aggiorna"* e tramite **pull-to-refresh touch** dall'alto verso il basso su dispositivi mobili.
- Touch target minimi `44×44px`, safe-area padding iOS/Android, nessun overflow orizzontale indesiderato, stati vuoti, skeleton di caricamento e banner errori contestuali.

---

## 6. Architettura

- **Stack:** `React 19` + `TypeScript` (`strict: true`, `noUncheckedIndexedAccess`) + `Vite` + `@supabase/supabase-js` + `lucide-react` + `vitest` (dev) deployati su **Vercel** verso **Supabase Cloud (`eu-central-1`, PostgreSQL 17)**.
- **Struttura `web/`:**
  - `src/lib/`: client Supabase, wrapper HTTP/timeout con `AbortSignal`, Result pattern (`Result<T, AppError>`), validatori runtime espliciti (nessun `any`, nessun `as T` cieco su payload DB/env), mapper errori PostgreSQL/PostgREST, helper date/settimana ISO `Europe/Rome`.
  - `src/services/`: moduli di accesso dati per `auth`, `shifts`, `unavailabilities`, `swaps`, `team`.
  - `src/components/` & `src/views/`: design system UI riutilizzabile, layout responsive con bottom-bar mobile / sidebar desktop, viste Manager e Dipendente.
- **Sicurezza e deploy:** `vercel.json` con header HTTP di sicurezza (`CSP` mirata sul dominio `*.supabase.co`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Strict-Transport-Security`), sole variabili `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` documentate in `.env.example`, zero chiavi privilegiate.
- **Igiene OneDrive:** script dedicato `scripts/verify-web.ps1` che copia `web/` in `%TEMP%` per eseguire `npm ci`, `tsc --noEmit`, `vitest run` e `vite build` mantenendo OneDrive completamente libero da `node_modules/` e `dist/`.

---

## 7. Qualità e test

- **Database:** `supabase/schema.sql`, `supabase/migrations/`, `supabase/seed.sql`, `supabase/verify.sql` (10 test invarianti + test negativi RLS in transazione `ROLLBACK`), 0 warning di sicurezza e 0 FK non indicizzate nei Supabase Advisors.
- **Frontend:** test unitari su validatori runtime, Result/error mapper, calcoli date/ore `Europe/Rome` e utilità settimana ISO; verifica `tsc --noEmit` + `vite build` reale tramite `scripts/verify-web.ps1`.
- **End-to-End & UI:** verifica live dei flussi autenticati Manager e Dipendente contro il progetto Supabase Cloud reale e controllo visivo desktop + viewport mobile.

---

## 8. Roadmap e confini

### MVP v1
- **Completato:** bonifica repository e configurazione igiene OneDrive; progettazione e migrazione schema DB v2 (`schema.sql`, `seed.sql`, `verify.sql`) su Supabase Cloud.
- **Da implementare:** applicativo frontend `web/` (`Obsidian Ops`), suite test unitari, `vercel.json`, collegamento GitHub/Vercel, verifica E2E live e `README.md` architetturale.

### Evoluzioni future (ipotetiche — NON confermate, fuori da v1)
- Export consuntivi ore in CSV/PDF, notifiche email/push asincrone, gestione template turni salvabili in DB.

### Fuori Scope esplicito (MVP v1)
- Real-time multi-utente (SignalR / WebSocket), elaborazione paghe/payroll, generazione automatica/AI dei turni, multi-tenancy SaaS, app mobile nativa, backend applicativo custom separato.
