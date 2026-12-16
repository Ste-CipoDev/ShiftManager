# MEMORY: ShiftManager

Log del perché: decisioni e razionale, scoperte tecniche, vincoli, errori e come sono stati corretti. Voci datate, la più recente in alto. Niente to-do: quelli stanno in `STATUS.md`.

## 2026-12-16: Chiusura ciclo Agent Council (SM-001..SM-007) e merge su main
- **Cicli completati e integrati (`SM-001`–`SM-007`):**
  - `SM-001` (`ShiftModal` + `ManagerPlannerView`): anteprima live non bloccante di durata, monte ore settimanale, sovrapposizioni `[)`, riposo `minRestHours`, assenze/permessi orari `Europe/Rome` ed estensione `listApprovedUnavailabilitiesForWeek` a `weekSunday + 1` per notturni domenicali (`shiftChecks.ts`).
  - `SM-002` (`EmployeeRequestsView`, `EmployeeHomeView`, `SwapProposalModal`): pre-verifica non bloccante su bacheca aperta, proposte ricevute e scambi 1:1 con query indicizzata `listEmployeeShiftsInRange`, privacy RLS rigorosa sui colleghi, risoluzione del limite alle 2 settimane e deduplicazione fetch settimane (`swapChecks.ts`, `SwapPreviewCard.tsx`).
  - `SM-003` (`ManagerRequestsView`): pre-verifica bidirezionale sugli scambi (`STALE_SWAP_REQUEST`, impatto ore/vincoli), rilevazione `SHIFTS_EXIST_IN_PERIOD` e assenze concorrenti nel reparto/team, `listShiftsForEmployeesInRange` con coalescenza/cap range e gestione esplicita dell'errore su `listShiftsByIds` (`managerReviewChecks.ts`, `ManagerReviewPreviewCard.tsx`).
  - `SM-004` (`ManagerPlannerView`): aggregazione pura read-only di copertura giornaliera, fasce `Mattina/Pomeriggio/Notte`, assenze approvate deduplicate e giorni scoperti su strip compatta, `<tfoot>` desktop e mobile `day-strip` (`plannerCoverage.ts`).
  - `SM-005` (`ManagerTeamView`): `ConfirmDialog` con anteprima impatti `ON DELETE SET NULL` per reparti/ruoli, badge d'uso, validazioni ed errori inline catalogo, strip riepilogo, ricerca/filtro reparto (incluso `Senza reparto`), protezione `busy` su chiusure modali/dialog, nota self-edit Manager e card mobile `< 768px` (`teamManagement.ts`).
  - `SM-006` (`UnavailabilityModal`, `EmployeeRequestsView`, `validation.ts`, `errors.ts`): pre-verifica live `UNAVAILABILITY_OVERLAP` e `SHIFTS_EXIST_IN_PERIOD` (fetch on-demand debounced `250ms` + `AbortController` senza import `services/*` nella modale), allineamento a `unavailabilities_max_span` (`<= 60` giorni di differenza, max 61 inclusivi) e condivisione primitive DAG aciclico con `managerReviewChecks.ts` (`unavailabilityChecks.ts`).
  - `SM-007` (`ui.tsx`, `AppShell.tsx`, modali, `day-strip`): fix focus-steal su `Modal` via `onCloseRef`/`closeDisabledRef` e `useEffect(..., [isOpen])` con cleanup completo `overflow`/focus, focus trap `Tab`/`Shift+Tab`, `aria-labelledby`, `closeDisabled` su `busy`/`editBusy`, roving `tabIndex` + frecce su `.day-strip`, Skip Link `#main-content` e label `.sr-only` sui badge (`a11y.ts`).
- **Vincoli preservati:** zero modifiche a `supabase/schema.sql`/RLS/RPC, zero nuove dipendenze npm, TypeScript `strict` (zero `any`, zero `as T`), suite Vitest cresciuta da `13` test (`3` file) a `83` test (`10` file), igiene OneDrive intatta (`node_modules/` e `dist/` mai lasciati in `web/`).
- **Backlog:** `SM-008` (anteprima copia settimana + normalizzazione `sqlerrm` in `copyReport`) registrata in `AGENT_COUNCIL_LOG.md` per eventuale ripresa futura.

## 2026-12-11: Frontend web/ (Obsidian Ops), documentazione e push su GitHub
- **Frontend `cipo-dev` (`web/`):** Realizzata l'applicazione completa React 19 + TypeScript (`strict`, `noUncheckedIndexedAccess`, zero `any`, zero `as T` su I/O) + Vite + `@supabase/supabase-js` + `lucide-react` con Design System scuro `Obsidian Ops` (`web/src/index.css`). Implementati validatori runtime (`validation.ts`), `Result<T, AppError>`, mapper errori DB (`errors.ts`), timeout/cancellazione (`fetchWithTimeout` 15s + `AbortSignal`), refresh su `visibilitychange` + pull-to-refresh mobile, viste distinte Manager (matrice desktop + agenda mobile, copia settimana, revisione con nota obbligatoria, gestione team/reparti/ruoli/attivazione/disattivazione) e Dipendente (home mobile-first, team sola lettura, assenze/permessi orari, cambi turno 2-step + bacheca `open`), più `vercel.json` con CSP e header HTTP di sicurezza.
- **Igiene OneDrive & Verifiche:** Creato `scripts/verify-web.ps1` che esegue `npm ci`, `tsc --noEmit` (0 errori), `vitest run` (3 file, 13/13 test superati) e `vite build` (`2.96s`) in `%TEMP%`, verificando `web/node_modules=False` e `web/dist=False`.
- **Documentazione & Remote:** Creati `README.md` (guida <10 min, credenziali demo, nota normativa D.Lgs. 66/2003, setup Vercel) e `docs/ARCHITECTURE.md`; collegato `origin` a `https://github.com/Ste-CipoDev/ShiftManager.git` e aggiornato `main` con push autorizzato.

## 2026-12-11: PRD v2, migrazione DB produzione (0 warning SQL) e verifiche live 10/10
- **Provisioning Supabase Cloud:** Messo in pausa `LinkedInScraper` (`eryppwpzojmdyftifmqp`) per liberare lo slot free tier e creato `ShiftManager` (`xjrtrwokycmqjquvlwmo`, `eu-central-1`, PostgreSQL 17.12, `https://xjrtrwokycmqjquvlwmo.supabase.co`).
- **Evoluzione modello dominio (v2 + v2.1):**
  - Aggiunti `departments` e `operational_roles` gestiti dal Manager; `shifts.role_label` reso opzionale per turni generici.
  - Doppia soglia su `profiles`: `contract_weekly_hours` (indicatore contratto/straordinari) + `max_weekly_hours` (limite rigido DB fino a `48h`), più `min_rest_hours >= 11h`.
  - Onboarding sicuro con `is_active = false` di default su auto-registrazione (`private.is_active_user()` blocca l'accesso ai dati finché un Manager non abilita l'account).
  - Permessi orari (`start_time`/`end_time` `TIME` opzionali su `kind = 'permesso'` single-day), blocco richieste duplicate/sovrapposte (`UNAVAILABILITY_OVERLAP`) e `review_note` obbligatoria su ogni rifiuto.
  - Flusso cambi turno a 2 step (`pending_colleague` → `respond_to_shift_swap` → `pending_manager` → `review_shift_swap`) + bacheca cessioni aperte (`open` → `claim_open_shift_swap`) e RPC Manager `deactivate_employee` (conserva storico passato, rimuove turni futuri) e `copy_previous_week_shifts`.
- **Azzeramento warning Advisors (lint `0014`, `0001`, `0029`):** Spostata `btree_gist` in `extensions`; aggiunti indici sulle FK; sostituita la vecchia funzione `get_team_directory()` con tabella read-only `public.team_directory` sincronizzata da `private.sync_team_directory()` (senza esporre email né soglie); convertite `respond_to_shift_swap` e `claim_open_shift_swap` a `SECURITY INVOKER` protette da RLS + trigger `private.guard_swap_update()`.
- **Verifiche live:** `seed.sql` caricato (`3` reparti, `4` ruoli, `5` profili, `13` turni, `2` assenze, `3` richieste cambio); `verify.sql` superato **10/10** in transazione rollback; `get_advisors` riporta **0 warning SQL** e **0 FK non indicizzate** (resta solo `auth_leaked_password_protection` da abilitare manualmente in Dashboard Auth).

## 2026-12-11: Progettazione database PostgreSQL (vincoli nativi, RLS, RPC ACID)
- **Modello dati snello (4 tabelle):** Unificata anagrafica utenti/dipendenti in `public.profiles` (collegata 1:1 a `auth.users` via trigger `private.handle_new_user()` che forza `app_role = 'employee'` ignorando eventuali claim modificabili in `user_metadata`), affiancata da `shifts`, `unavailabilities` (`DATE` pure) e `shift_swap_requests`.
- **Vincoli di dominio nativi e scambi 1:1 atomici:** L'exclusion constraint GIST `shifts_no_overlap_excl` e il constraint trigger `trg_validate_shift_rules` (riposo minimo `11h`, tetto `48h` settimanali ISO in `Europe/Rome`, blocco su indisponibilità approvate) sono `DEFERRABLE INITIALLY DEFERRED`. In questo modo uno scambio 1:1 su turni sovrapposti eseguito con un singolo `UPDATE` dentro `public.review_shift_swap` non genera falsi positivi intermedi e viene validato atomicamente al `SET CONSTRAINTS ALL IMMEDIATE;`.
- **Sicurezza e concorrenza:** Helper `private.is_manager()` isolato nello schema `private` (non esposto da PostgREST) con `SET search_path = ''`; tutte le policy RLS usano `TO authenticated` e `(select auth.uid())`; le RPC `review_shift_swap` e `review_unavailability` sono `SECURITY INVOKER` e acquisiscono lock su `profiles` e `shifts` in ordine deterministico di UUID (`ORDER BY id FOR UPDATE`) per prevenire deadlock.

## 2026-12-10: Conferma PRD, bonifica legacy e inizializzazione repository pulito
- **Decisione:** `PRD.md` confermato formalmente da Stefano. Eseguita la bonifica irreversibile autorizzata con eliminazione definitiva di `Turni.Client/`, `Turni.Server/`, `Turni.Shared/`, `ShiftManager.Tests/`, `ShiftManager.slnx`, `.antigravity/`, `.github/` e del vecchio `.git/`.
- **Nuova baseline:** Inizializzato un nuovo repository Git pulito sul branch `main` con `.gitignore` aggiornato (React/Vite/TS + `.antigravity/` + `.agents/`) e `AGENTS.md` locale di progetto per garantire la regola di igiene OneDrive (divieto di `node_modules/` e `dist/` permanenti).

## 2026-12-10: Decisioni architetturali e stack da re-interview (/grill-me)
- **Scopo e fruizione:** Rifondazione integrale con doppio obiettivo: applicazione online reale usabile ovunque (ruoli **Manager** e **Dipendente**) e repository di riferimento lineare e leggibile per corsi, talk e articoli.
- **Perimetro MVP v1:** Core Planner (anagrafica dipendenti/ruoli, griglia settimanale, vincoli reali: no-overlap, riposo minimo **11 ore** e tetto **48 ore** settimanali ex D.Lgs. 66/2003) + Self-Service multi-ruolo (auth Manager/Dipendente, RLS, ferie/indisponibilità, cambio turno atomico con approvazione). Esclusi esplicitamente SignalR/real-time, export/reportistica, AI scheduling, multi-tenancy e app mobile nativa.
- **Architettura e Stack (ispirato a Flussio, target Cloud):** Eliminati Blazor WASM, SignalR e la struttura a 3 progetti (`Client/Server/Shared`). Adottato **Frontend React + TypeScript (Vite)** su **Vercel** collegato via HTTPS a **Supabase Cloud (piano gratuito)** (PostgreSQL + Auth + RLS + RPC transazionali ACID `FOR UPDATE`) al posto di Hetzner per massima replicabilità didattica, con schema SQL e seed versionati nel repo e regola di igiene OneDrive (niente `node_modules/`/`dist/` permanenti).
- **Strategia Git e bonifica legacy:** Abbandono completo della vecchia storia e creazione di un nuovo repository Git pulito da zero, con eliminazione diretta di `Turni.*`, `ShiftManager.Tests` e `.git/` senza archivio di backup (da eseguire solo dopo conferma di `PRD.md` e approvazione esplicita del piano di reversibilità).

## 2026-12-10: Riattivazione in Fase PRD per riprogettazione integrale
- **Decisione:** Progetto riattivato come cantiere attivo (slot WIP 2/2 insieme a `SottoCopertura`) per un rifacimento/refactoring completo.
- **Approccio:** Mettere in discussione da zero struttura, stack tecnologico (legacy Blazor WASM + SignalR) e architettura per allineare il progetto allo standard `cipo-dev`. Nessuna riga di codice prima della conferma esplicita del `PRD.md`.

## 2026-12-10: Pulizia artefatti locali e cache su OneDrive
- **Intervento:** Rimossi `Turni.Client/{bin,obj}`, `Turni.Server/{bin,obj}`, `Turni.Shared/{bin,obj}`, `ShiftManager.Tests/{bin,obj}`, `.vs/`, `Turni.Server/logs/`, i file `*.user` e `.antigravity_legacy/` (`4.473` file, `~388,11 MB`).
- **Razionale:** Alleggerire OneDrive su progetto in pausa eliminando artefatti di compilazione .NET, log e il vecchio archivio `.antigravity_legacy/` non tracciato, preservando `Turni.Client/wwwroot/lib/bootstrap/dist/`, `.antigravity/` e `.github/workflows/`.

## 2026-10-19: Congelamento in pausa per rispetto WIP limit

Progetto posto in pausa senza task aperti per concentrare lo sviluppo sui progetti prioritari (Martini ERP e Spiritbane). Ripresa da valutare solo al completamento dei deliverable attivi.

## 2026-10-19: Transizione al modello operativo unificato

Archiviata la vecchia configurazione multi-agente in '.antigravity_legacy/'. Adottato il flusso operativo lineare standard con tracciamento centralizzato STATUS/MEMORY.
