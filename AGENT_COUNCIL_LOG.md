# ShiftManager — Agent Council Log

Registro permanente e append-only delle decisioni, analisi, valutazioni, implementazioni e verifiche dello **ShiftManager Agent Council**.

> **Regole chiave del Council**
> - **Unicità di ciclo:** Il Researcher avvia un ciclo alla volta con **una sola proposta** concreta, ad alto valore e coerente con `PRD.md` e `MEMORY.md`.
> - **Finestra operativa:** Finestra minima di lavoro di 60 minuti (salvo blocchi esterni/Sez. 6 o completamento naturale del piano).
> - **Divieto di modifiche fuori processo:** Nessuna modifica al codice applicativo senza approvazione motivata dell'Evaluator e autorizzazione/verifica esplicita del Supervisor.
> - **Escalation obbligatoria (Sezione 6):** Proposte che comportano modifiche sostanziali a regole di business, permessi/sicurezza, costi ricorrenti, nuovi servizi esterni, modifiche sostanziali allo schema DB, contraddizioni con `PRD.md`, elementi fuori scope MVP v1 o rischi su dati/utenti esistenti vengono **bloccate** e sottoposte all'utente.
> - **Standard obbligatori:** Rispetto rigoroso di `PRD.md`, `AGENTS.md`, `cipo-dev`, `cipo-method`, `cipo-audit`, igiene OneDrive (`web/node_modules/`, `web/dist/`, `web/dist-ssr/` mai presenti su OneDrive; verifiche in `%TEMP%` tramite `scripts/verify-web.ps1`) e messaggi di commit in **italiano** (Conventional Commits).
> - **Integrità del registro e dei file locali:** Non cancellare decisioni precedenti e non riscrivere la storia; documentare anche proposte rifiutate, rimandate o bloccate. Preservare intatto `STATUS.md` (modificato localmente dall'utente).

> **Modalità di Esecuzione Attiva: CICLO AUTONOMO CONTINUO**
> - **Cadenza e isolamento cicli:** Catena di timer one-shot (`schedule`) ≥ 60 minuti dall'avvio del ciclo precedente, con zero sovrapposizioni tra cicli e arresto/pausa immediati su ordine esplicito dell'utente o su escalation Sezione 6.
> - **Limite tecnico documentato:** Il timer `schedule` è legato alla sessione attiva di Antigravity; in caso di chiusura o riavvio dell'app o del PC il timer non sopravvive al riavvio, ma `AGENT_COUNCIL_LOG.md` conserva timestamp e stato per consentire la ripresa ordinata da `SM-002` (o dal successivo ciclo pianificato).
> - **Convenzione branching continuo:** Ogni nuovo ciclo `SM-XXX` dirama `feature/SM-XXX-<slug>` dall'ultimo branch del Council completato, mantenendo cumulativi i miglioramenti e `AGENT_COUNCIL_LOG.md` senza eseguire push diretti non revisionati su `main` (per evitare deploy automatici non validati su Vercel).

---

## Snapshot Iniziale (Avvio Council)

- **Data avvio:** `2026-12-13`
- **Branch attivo:** `main` (allineato a `origin/main`)
- **HEAD commit:** `1cbe5f232b71360422cc0b4ba273b493e8b856d8` (`1cbe5f2`) — `feat: realizzato frontend web Obsidian Ops, test unitari, documentazione e script verifica OneDrive`
- **Ultimi commit su `main`:**
  - `1cbe5f2` — `feat: realizzato frontend web Obsidian Ops, test unitari, documentazione e script verifica OneDrive`
  - `25ee9d4` — `feat: completato PRD v2, schema DB produzione con RPC SECURITY INVOKER e verifiche live 10/10`
  - `f7a1726` — `feat: definito schema PostgreSQL con vincoli 11h/48h, RLS, RPC ACID e seed demo`
  - `36481a8` — `chore: inizializzato repository pulito con PRD, configurazione e tracciamento`
- **Stato Working Tree (`git status`):**
  - `M STATUS.md` — modifica locale preesistente dell'utente (compattamento tabella task con mantenimento del solo Task #6 `in corso` e aggiornamento sezione `Blocchi`). **Da preservare rigorosamente intatta** e mai aggiungere ai commit delle proposte.
- **Igiene OneDrive iniziale:** `web/node_modules/` (`False`), `web/dist/` (`False`), `web/dist-ssr/` (`False`).
- **Riepilogo Stack & PRD MVP v1:**
  - **Architettura:** Client-to-Supabase diretta (`React 19` + `TypeScript` `strict` / `noUncheckedIndexedAccess` + `Vite` + `@supabase/supabase-js` + `lucide-react` + `vitest` dev) deployabile su **Vercel** verso **Supabase Cloud** (`eu-central-1`, PostgreSQL 17, progetto `xjrtrwokycmqjquvlwmo`), zero backend custom intermedio.
  - **Design System:** `Obsidian Ops` (tema scuro ad alto contrasto, zero emoji, `tabular-nums`, icone `lucide-react`, desktop-first per Manager + mobile-first per Dipendente, refresh deterministico + `visibilitychange` + pull-to-refresh).
  - **Invarianti & Sicurezza DB:** No overlap (GIST exclusion `DEFERRABLE`), max 13h per turno, riposo minimo 11h (`min_rest_hours`), tetto max 48h settimanali ISO `Europe/Rome` (`max_weekly_hours`, turni notturni contabilizzati su `starts_at`), coerenza bidirezionale indisponibilità/permessi orari, sign-up `in attesa` (`is_active = false`), directory `public.team_directory` senza email/soglie, RLS rigorose e RPC ACID (`FOR UPDATE`, `SET search_path = ''`, zero `SECURITY DEFINER` in `public`).
  - **Stato attuale (`STATUS.md`):** Fase `test`; Task #6 (`Push su nuovo repo GitHub, deploy Vercel, test E2E e README.md didattico`) `in corso` (mancano collegamento/deploy Vercel e verifica E2E browser live). Nota da `MEMORY.md`: `auth_leaked_password_protection` segnalato come azione manuale in Dashboard Supabase Auth; in `STATUS.md` riga finale `- Nessun blocco : -` (refuso minore locale da non alterare).

---

## Registro Decisioni e Cicli

| ID | Data | Researcher | Fonti | Proposta | Evaluator | Decisione | Developer | File modificati | Test | Audit | Git | Stato |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| — | 2026-12-13 | — | `AGENTS.md`, `PRD.md`, `MEMORY.md`, `STATUS.md` | Inizializzazione ShiftManager Agent Council e snapshot iniziale | — | APPROVATO (Avvio Sez. 8) | — | `AGENT_COUNCIL_LOG.md` | N/A (solo doc) | N/A (nessun codice) | `1cbe5f2` (preesistente) | COMPLETATO |
| SM-001 | 2026-12-13 | `council-researcher` | `PRD.md`, `supabase/schema.sql`, `ShiftModal.tsx`, `ManagerPlannerView.tsx`, `dates.ts` | Anteprima live ore settimanali e pre-verifica vincoli (`overlap`, riposo `minRestHours`, assenze/permessi, tetto ore) in `ShiftModal` | `council-evaluator` (`9f877c5c`) | APPROVATO con modifiche vincolanti (no Sez. 6) | `council-developer` (`680d1b1f`) | `web/src/lib/shiftChecks.ts`, `web/src/lib/shiftChecks.test.ts`, `web/src/components/ShiftModal.tsx`, `web/src/views/ManagerPlannerView.tsx`, `web/src/index.css` | `verify-web.ps1`: `tsc` 0 err, `vitest` 4/4 file 26/26 test, `vite build` 2.97s; OneDrive pulito | `cipo-audit`: `GO CON RISERVE` (0 `FAIL` introdotti; 3 vuln. preesistenti lockfile + verifiche esterne) | `feature/SM-001-anteprima-vincoli-modale` (`37f0a2b` + log) | COMPLETATO |
| SM-002 | 2026-12-14 | `council-researcher` (`8183d77a`) | `7shifts.com`, `deputy.com`, `wheniwork.com`, `PRD.md`, `schema.sql`, `EmployeeRequestsView.tsx`, `EmployeeHomeView.tsx`, `SwapProposalModal.tsx`, `shiftChecks.ts`, `shifts.ts` | Pre-verifica non bloccante compatibilità e impatto ore su Bacheca team, Proposte ricevute e `SwapProposalModal` (+ fix finestra `EmployeeHomeView`) | `council-evaluator` (`7fb7d936`) | APPROVATO con modifiche vincolanti (no Sez. 6) | `council-developer` (`cfed6b3d`) | `web/src/lib/shiftChecks.ts`, `web/src/lib/swapChecks.ts`, `web/src/lib/swapChecks.test.ts`, `web/src/services/shifts.ts`, `web/src/components/SwapPreviewCard.tsx`, `web/src/components/SwapProposalModal.tsx`, `web/src/views/EmployeeHomeView.tsx`, `web/src/views/EmployeeRequestsView.tsx`, `web/src/index.css` | `verify-web.ps1`: `tsc` 0 err, `vitest` 5/5 file 35/35 test, `vite build` 2.97s; OneDrive pulito | `cipo-audit`: `PASS` codice/privacy RLS/TS strict/XSS/segreti (`DA VERIFICARE (Esterno)` runtime Supabase/Vercel) | `feature/SM-002-preverifica-scambi-dipendente` (`2849fbb` + log) | COMPLETATO |
| SM-003 | 2026-12-14 | `council-researcher` (`bb98e154`) | `7shifts.com`, `deputy.com`, `wheniwork.com`, `joinhomebase.com`, `PRD.md`, `schema.sql`, `ManagerRequestsView.tsx`, `ReviewDecisionModal.tsx`, `shiftChecks.ts`, `shifts.ts` | Pre-verifica operativa non bloccante su cambi turno (`STALE_SWAP_REQUEST`, impatto ore/vincoli su entrambi i colleghi) e assenze (`SHIFTS_EXIST_IN_PERIOD`, assenze concorrenti reparto/team) in `ManagerRequestsView` (+ fix errore `listShiftsByIds`) | `council-evaluator` (`059a740b`) | APPROVATO con modifiche vincolanti (no Sez. 6) | `council-developer` (`93ee14b8`) | `web/src/lib/managerReviewChecks.ts`, `web/src/lib/managerReviewChecks.test.ts`, `web/src/lib/swapChecks.ts`, `web/src/services/shifts.ts`, `web/src/components/ManagerReviewPreviewCard.tsx`, `web/src/views/ManagerRequestsView.tsx`, `web/src/index.css` | `verify-web.ps1`: `tsc` 0 err, `vitest` 6/6 file 46/46 test, `vite build` 2.96s; OneDrive pulito | `cipo-audit`: `PASS` codice/RLS/TS strict/XSS/AbortSignal/zero dipendenze (`DA VERIFICARE (Esterno)` informative/DPA extra-repo) | `feature/SM-003-preverifica-revisioni-manager` (`7b3ac67` + log) | COMPLETATO |
| SM-004 | 2026-12-14 | `council-researcher` (`5a99db67`) | `7shifts.com`, `deputy.com`, `wheniwork.com`, `joinhomebase.com`, `PRD.md`, `ManagerPlannerView.tsx`, `dates.ts`, `shiftChecks.ts`, `index.css` | Riepilogo copertura giornaliera, fasce orarie (`M/P/N`), assenze approvate deduplicate e indicatori scopertura in `ManagerPlannerView` (desktop `<tfoot>`, `.planner-summary-strip` e mobile) | `council-evaluator` (`7e37cb4c`) | APPROVATO con modifiche vincolanti (no Sez. 6) | `council-developer` (`90a2b69d`) | `web/src/lib/plannerCoverage.ts`, `web/src/lib/plannerCoverage.test.ts`, `web/src/views/ManagerPlannerView.tsx`, `web/src/index.css` | `verify-web.ps1`: `tsc` 0 err, `vitest` 7/7 file 54/54 test, `vite build` 3.01s; OneDrive pulito | `cipo-audit`: `GO` (`0 FAIL`; `PASS` codice/TS strict/accessibilità/OneDrive; `DA VERIFICARE (Esterno)` headers/CCNL) | `feature/SM-004-riepilogo-copertura-planner` (`e91b7c5` + log) | COMPLETATO |

---

## Schede Dettagliate dei Cicli

*(Sezione pronta per accogliere le schede estese di ogni ciclo `SM-XXX` secondo il formato Sez. 7.)*

### SM-001 — Anteprima live ore settimanali e pre-verifica vincoli in `ShiftModal`

- **Ciclo:** `SM-001` (`2026-12-13`)
- **Proposta:** Introduzione in `ShiftModal` di un'anteprima live non bloccante che calcola durata turno, monte ore settimanale previsto (`assegnate -> previste / contratto / max`) e pre-verifica sovrapposizioni, riposo minimo (`minRestHours`), conflitti con ferie/indisponibilità/permessi orari approvati e date fuori settimana caricata, mantenendo PostgreSQL come unica autorità bloccante al salvataggio.
- **Ricerca:** Analizzati `PRD.md` (§3.B, §4, §5), `supabase/schema.sql` (`private.validate_shift_rules`), `web/src/components/ShiftModal.tsx`, `web/src/views/ManagerPlannerView.tsx`, `web/src/lib/dates.ts`, `web/src/services/shifts.ts` e `web/src/services/unavailabilities.ts`. Individuato il gap UX per cui il Manager scopre le violazioni dei vincoli solo dopo il round-trip verso PostgreSQL.
- **Valutazione (`council-evaluator` `9f877c5c`):** `APPROVATA` con modifiche vincolanti (nessuna ricaduta in Sezione 6): uso di `web/src/types/domain.ts`, validazione rigorosa di `dateIso` e orari prima di `toRomeIsoTimestamp`, parità fedele con `private.validate_shift_rules()` (`minRestHours` dinamico per profilo, `endsMs - 1` per evitare falsi conflitti `16:00-00:00`, `permesso` orario `tstzrange [)` `Europe/Rome`, esclusione `editingShiftId`, stato `info` fuori settimana), estensione `listApprovedUnavailabilitiesForWeek` a `addDaysIso(weekSunday, 1)` e `defaultCreateDate` in `ManagerPlannerView.tsx`, box unico `aria-live="polite"` in `Obsidian Ops` senza mai disabilitare il pulsante di salvataggio su `warn`/`danger`/`info`. Autorizzato dal Supervisor prima dell'implementazione.
- **Implementazione (`council-developer` `680d1b1f`):**
  - `web/src/lib/shiftChecks.ts` (`357` righe): modulo puro `evaluateShiftDraft(params)` (`strict: true`, zero `any`, zero `as T`).
  - `web/src/lib/shiftChecks.test.ts` (`486` righe, `13` test unitari): copertura completa di `ok`, `OVER_CONTRACT`, `WEEKLY_HOURS_EXCEEDED`, `OVERLAP`, adiacenza vs `REST_VIOLATION` con `minRestHours` custom e margine domenica/lunedì, turni notturni domenicali, `16:00-00:00` prima di ferie, permessi orari `TIME`, edit con cambio dipendente, DST primavera (`7h`) e autunno (`9h`), `OUT_OF_LOADED_WEEK`, `INVALID_INPUT`, `INVALID_DURATION` (`> 13h`) e `EMPLOYEE_UNAVAILABLE`.
  - `web/src/components/ShiftModal.tsx`: integrazione `evaluateShiftDraft` via `useMemo`, banner compatto `Obsidian Ops` (`alert-${evaluation.severity}`, `aria-live="polite"`, `mono tabular`, icone `lucide-react`, zero emoji), submit mai disabilitato dall'anteprima.
  - `web/src/views/ManagerPlannerView.tsx`: `defaultCreateDate`, estensione `listApprovedUnavailabilitiesForWeek` a `addDaysIso(weekSunday, 1)`, passaggio `weekMonday`, `shifts` e `approvedUnavailabilities` a `<ShiftModal />`.
  - `web/src/index.css`: classi `.shift-preview-*` coerenti con il design system `Obsidian Ops`.
- **Verifiche (`scripts/verify-web.ps1` contro-verificato dal Supervisor):** `tsc --noEmit` (`0` errori), `vitest run` (`4/4` file, `26/26` test superati: `13` nuovi in `shiftChecks.test.ts` + `13` esistenti), `vite build` (`2.97s`, bundle `dist/assets/index-DBiuZIRT.js 568.55 kB`), igiene OneDrive confermata (`web/node_modules=False`, `web/dist=False`, `web/dist-ssr=False`). `STATUS.md` preservato intatto (`M STATUS.md` locale utente escluso dal commit).
- **Audit (`cipo-audit`):** Verdetto `GO CON RISERVE` — zero `FAIL` introdotti dalle modifiche `SM-001`; `PASS` su TypeScript strict, assenza `any`/`as T`, assenza XSS/HTML non sanitizzato, nessun segreto esposto, integrità invarianti DB/RLS e nota D.Lgs. 66/2003; `DA VERIFICARE (Esterno)` su security headers runtime Vercel, rate limiting Supabase Auth, 3 vulnerabilità preesistenti nel lockfile non modificato (`1 moderate, 2 critical` segnalate da `npm ci`) e adempimenti documentali GDPR.
- **GitHub:** Branch `feature/SM-001-anteprima-vincoli-modale`, commit codice `37f0a2b75853e6785d24b3ef91ad6503609d9410` (`feat: [SM-001] aggiunta anteprima live ore settimanali e vincoli nel modale turno`), push confermato su `origin/feature/SM-001-anteprima-vincoli-modale`.
- **Stato:** `COMPLETATO`

### SM-002 — Pre-verifica compatibilità e impatto ore su Scambi Turno e Bacheca Dipendente

- **Ciclo:** `SM-002` (`2026-12-14`)
- **Proposta:** Estensione ai flussi self-service del Dipendente (`Bacheca team`, `Proposte ricevute` e `SwapProposalModal`) di una pre-verifica informativa non bloccante su compatibilità e monte ore settimanale, superando anche il limite alle 2 settimane di `EmployeeHomeView` per proposte 1:1.
- **Ricerca (`council-researcher` `8183d77a`):** Riferimenti operativi da `7shifts.com`, `deputy.com`, `wheniwork.com` incrociati con `PRD.md`, `supabase/schema.sql`, `EmployeeRequestsView.tsx`, `EmployeeHomeView.tsx`, `SwapProposalModal.tsx`, `shiftChecks.ts`, `dates.ts`, `shifts.ts`.
- **Valutazione (`council-evaluator` `7fb7d936`):** `APPROVATA` con modifiche vincolanti (nessuna ricaduta in Sezione 6): estrazione di `evaluateCandidateShiftAssignment` in `shiftChecks.ts` per azzerare duplicazioni con `swapChecks.ts`; aggiunta di `listEmployeeShiftsInRange` su indice `(employee_id, starts_at)` (finestra max 56 giorni da `currentMonday`, degradazione graceful a `info`); calcolo esatto scambi 1:1 stessa settimana vs settimane ISO diverse (esclusione `outgoingShift.id`); privacy RLS rigorosa sui colleghi (solo overlap certo + riposo `< 11h` sui turni visibili, mai soglie/assenze altrui); deduplicazione fetch settimane e unione turni in `EmployeeHomeView.tsx`; gestione errore su `listShiftsByIds` in `EmployeeRequestsView.tsx`; pulsanti di azione mai disabilitati. Autorizzato dal Supervisor prima dell'implementazione.
- **Implementazione (`council-developer` `cfed6b3d`):**
  - `web/src/lib/shiftChecks.ts`: estratto `evaluateCandidateShiftAssignment`, `computeWeekHours`, `roundHours2`, `floorHours1`, `resolveOverallSeverity`.
  - `web/src/lib/swapChecks.ts` (`402` righe) + `web/src/lib/swapChecks.test.ts` (`424` righe, `9` test): `evaluateIncomingSwapForEmployee` e `evaluateColleagueSwapPreview` (`strict: true`, zero `any`, zero `as T`).
  - `web/src/services/shifts.ts`: aggiunta `listEmployeeShiftsInRange(employeeId, rangeStartIso, rangeEndIso, signal)`.
  - `web/src/components/SwapPreviewCard.tsx` (`144` righe) + `web/src/components/SwapProposalModal.tsx` + `web/src/index.css`: banner `Obsidian Ops` (`aria-live="polite"`, `mono tabular`, `lucide-react`, zero emoji), ordinamento cronologico `colleagueShifts`, anteprime `direct_transfer` e `one_to_one` con nota privacy RLS, submit sempre attivo.
  - `web/src/views/EmployeeHomeView.tsx`: deduplicazione `distinctWeeks`, `mergedTeamShifts` (`upcomingPool` + `weekShifts`), `loadedWeekMondays`, passaggio `profile` e `approvedUnavailabilities` a `SwapProposalModal`.
  - `web/src/views/EmployeeRequestsView.tsx`: controllo errore `listShiftsByIds`, fetch `listEmployeeShiftsInRange` su finestra max 56 giorni con fallback `info`, `IncomingSwapPreviewBox` su `Proposte ricevute` e `Bacheca team`, pulsanti `Rifiuta` / `Accetta proposta` / `Mi propongo` sempre attivi.
- **Verifiche (`scripts/verify-web.ps1` contro-verificato dal Supervisor):** ExitCode `0`, `tsc --noEmit` (`0` errori), `vitest run` (`5/5` file, `35/35` test superati: `9` nuovi in `swapChecks.test.ts` + `13` in `shiftChecks.test.ts` + `13` preesistenti), `vite build` (`2.97s`), igiene OneDrive verificata (`web/node_modules=False`, `web/dist=False`, `web/dist-ssr=False`), `STATUS.md` intatto.
- **Audit (`cipo-audit`):** `PASS` su TS strict, XSS, segreti, privacy RLS colleghi, `AbortSignal` e zero nuove dipendenze; `DA VERIFICARE (Esterno)` su runtime Supabase/Vercel e 3 vulnerabilità preesistenti nel lockfile non toccato.
- **GitHub:** Branch `feature/SM-002-preverifica-scambi-dipendente` (diramato da `feature/SM-001-anteprima-vincoli-modale` a `f3132cc`), commit codice `2849fbb88635334cdc7a51bda7e1c0a3e07b8281` (`feat: [SM-002] aggiunta pre-verifica compatibilita e ore su scambi turno e bacheca`), pushato su `origin/feature/SM-002-preverifica-scambi-dipendente`.
- **Stato:** `COMPLETATO`

### SM-003 — Pre-verifica operativa su Cambi turno e Assenze in `ManagerRequestsView`

- **Ciclo:** `SM-003` (`2026-12-14`)
- **Proposta:** Pre-verifica informativa non bloccante nella scheda `Da revisionare` di `ManagerRequestsView.tsx` sia per `pendingManagerSwaps` (stato `STALE_SWAP_REQUEST`, impatto ore e vincoli su entrambi i collaboratori coinvolti) sia per `pendingUnavails` (`SHIFTS_EXIST_IN_PERIOD` incluse fasce orarie `TIME` e turni notturni, più assenze concorrenti in reparto/team), risolvendo inoltre la mancata gestione dell'errore su `listShiftsByIds`.
- **Ricerca (`council-researcher` `bb98e154`):** Fonti `7shifts.com`, `deputy.com`, `wheniwork.com`, `joinhomebase.com` + `PRD.md`, `supabase/schema.sql`, `ManagerRequestsView.tsx`, `ReviewDecisionModal.tsx`, `shiftChecks.ts`, `shifts.ts`.
- **Valutazione (`council-evaluator` `059a740b`):** `APPROVATA` con modifiche vincolanti (nessuna ricaduta in Sezione 6): query mirata `listShiftsForEmployeesInRange` su indice `(employee_id, starts_at)` con `buildShiftFetchPlan` (coalescenza gap `<= 3` giorni, split max `65` giorni, cap `6` query, margine `-1d` per notturni); gestione esplicita errore `listShiftsByIds` e fallback `'info'` su errore fetch ausiliaria; caricamento `listDepartments` con isolamento `departmentId === null`; assenze concorrenti `approved` + `pending` attive (mai `rejected`) con verifica oraria tra due `permesso`; riuso `evaluateIncomingSwapForEmployee(..., { allowPastShift: true })` e `computeWeekHours`/`roundHours2`; `ReviewDecisionModal.tsx` invariato (`YAGNI`), nessun calcolo su tab `Storico` e pulsanti azione sempre attivi. Autorizzato dal Supervisor prima dell'implementazione.
- **Implementazione (`council-developer` `93ee14b8`):**
  - `web/src/services/shifts.ts`: aggiunta `listShiftsForEmployeesInRange(employeeIds, rangeStartIso, rangeEndIso, signal?)` con `.in('employee_id', [...employeeIds])`.
  - `web/src/lib/swapChecks.ts`: aggiunto parametro opzionale `allowPastShift?: boolean` (default `false`) in `evaluateIncomingSwapForEmployee`.
  - `web/src/lib/managerReviewChecks.ts` (`673` righe) + `web/src/lib/managerReviewChecks.test.ts` (`609` righe, `11` test): `buildShiftFetchPlan`, `isIsoWeekCovered`, `isDatePeriodCovered`, `evaluateManagerSwapReview`, `evaluateManagerUnavailabilityReview` (`strict: true`, zero `any`, zero `as T`).
  - `web/src/components/ManagerReviewPreviewCard.tsx` (`360` righe) + `web/src/index.css` (`+45` righe): `ManagerSwapPreviewBox` e `ManagerUnavailabilityPreviewBox` (`Obsidian Ops`, `aria-live="polite"`, `mono tabular`, icone `lucide-react`, zero emoji).
  - `web/src/views/ManagerRequestsView.tsx`: `listDepartments`, gestione errore `listShiftsByIds`, fetch pianificata `listShiftsForEmployeesInRange` con fallback graceful `'info'`, anteprime solo sul tab `pending`, pulsanti `Rifiuta` / `Approva cambio` / `Approva` mai disabilitati.
- **Verifiche (`scripts/verify-web.ps1` contro-verificato dal Supervisor):** ExitCode `0`, `tsc --noEmit` (`0` errori), `vitest run` (`6/6` file, `46/46` test superati: `11` nuovi in `managerReviewChecks.test.ts` + `35` preesistenti), `vite build` (`2.96s`), igiene OneDrive verificata (`web/node_modules=False`, `web/dist=False`, `web/dist-ssr=False`), `ReviewDecisionModal.tsx`, `supabase/schema.sql` e `STATUS.md` invariati.
- **Audit (`cipo-audit`):** `PASS` su TS strict, sicurezza codice/XSS, RLS, `AbortSignal`, zero nuove dipendenze; `DA VERIFICARE (Esterno)` su informative/DPA extra-repository e runtime Vercel/Supabase.
- **GitHub:** Branch `feature/SM-003-preverifica-revisioni-manager` (diramato da `feature/SM-002-preverifica-scambi-dipendente` a `a125460`), commit codice `7b3ac6707a7dd1a32eaea81787136b57134195ca` (`feat: [SM-003] aggiunta pre-verifica operativa su cambi turno e assenze in ManagerRequestsView`), pushato su `origin/feature/SM-003-preverifica-revisioni-manager`.
- **Stato:** `COMPLETATO`

### SM-004 — Riepilogo copertura giornaliera, fasce orarie e indicatori scopertura in `ManagerPlannerView`

- **Ciclo:** `SM-004` (`2026-12-14`)
- **Proposta:** Aggregazione pura read-only lato client nella vista `ManagerPlannerView.tsx` per mostrare copertura giornaliera (`Lun–Dom`), fasce orarie (`Mattina 05:00-12:59`, `Pomeriggio 13:00-20:59`, `Notte 21:00-04:59`), ore schedulate vs contrattuali sul perimetro filtrato (`activeEmployees` / `selectedDeptId`), assenze approvate deduplicate e giorni scoperti (`0` turni), su barra compatta, `<tfoot>` desktop e `day-strip`/riepilogo mobile, senza query aggiuntive.
- **Ricerca (`council-researcher` `5a99db67`):** Fonti `7shifts.com`, `deputy.com`, `wheniwork.com`, `joinhomebase.com` + analisi di `PRD.md` (§1, §3.B, §5, §8), `ManagerPlannerView.tsx`, `dates.ts`, `shiftChecks.ts`, `index.css`.
- **Valutazione (`council-evaluator` `7e37cb4c`):** `APPROVATA` con modifiche vincolanti (nessuna ricaduta in Sezione 6): barra unica compatta `.planner-summary-strip` (`YAGNI`) con flag attenzione (`Al max`, `In extra`, `Assenze`) mostrati solo se `> 0`; mutua esclusività tra `atLimitEmployeeCount` (`>= maxWeeklyHours`) e `overContractOnlyEmployeeCount` (`> contractWeeklyHours && < maxWeeklyHours`); riuso helper `dates.ts` e `roundHours2` con guardia `Number.isFinite(Date.parse(...))`; filtraggio rigoroso sui soli `activeEmployees` e sui 7 `weekDays` (scartando i margini `-1d` e `+7d`); correzione bordo separatore `<tbody>`/`<tfoot>` in `index.css`, `<tfoot>` non sticky verticalmente con `.matrix-col-employee` sticky a sinistra, e `.day-strip-btn` compatto (`{shiftCount}t` + `.mobile-day-summary`). Autorizzato dal Supervisor prima dell'implementazione.
- **Implementazione (`council-developer` `90a2b69d`):**
  - `web/src/lib/plannerCoverage.ts` (`236` righe): `classifyRomeShiftPeriod` e `computeWeeklyCoverage` (`strict: true`, zero `any`, zero `as T`).
  - `web/src/lib/plannerCoverage.test.ts` (`426` righe, `8` test): fasce `M/P/N` su confini CET/CEST, turno spezzato, giorno scoperto, mutua esclusività `Max`/`Extra`, esclusione margini `-1d`/`+7d` e inattivi, deduplicazione assenze (`full` vs `hourly`), permessi notturni/DST e input malformati.
  - `web/src/views/ManagerPlannerView.tsx`: `.planner-summary-strip`, `<tfoot>` desktop non sticky verticalmente, `.day-strip-btn` con `{shiftCount}t` e `.mobile-day-summary` (`aria-live="polite"`), zero query aggiuntive, icone `lucide-react`, `mono tabular`, zero emoji.
  - `web/src/index.css` (`+171/-10`): stili `.planner-summary-*`, `.matrix-table tfoot`, `.period-chip`, `.day-strip-count`, `.mobile-day-summary` e correzione selettore `border-bottom: 0` per preservare il bordo tra `<tbody>` e `<tfoot>`.
- **Verifiche (`scripts/verify-web.ps1` contro-verificato dal Supervisor):** ExitCode `0`, `tsc --noEmit` (`0` errori), `vitest run` (`7/7` file, `54/54` test superati: `8` nuovi in `plannerCoverage.test.ts` + `46` preesistenti), `vite build` (`3.01s`), igiene OneDrive verificata (`web/node_modules=False`, `web/dist=False`, `web/dist-ssr=False`), `STATUS.md`, `supabase/`, `web/src/services/`, `ShiftModal.tsx`, `dates.ts` e `shiftChecks.ts` invariati.
- **Audit (`cipo-audit`):** `GO` — zero `FAIL`; `PASS` su codice/TS strict/accessibilità/OneDrive; `DA VERIFICARE (Esterno)` su headers/CCNL.
- **GitHub:** Branch `feature/SM-004-riepilogo-copertura-planner` (diramato da `feature/SM-003-preverifica-revisioni-manager` a `6e58757`), commit codice `e91b7c56d2b97106790d01f3f867fac4e65fc744` (`feat: [SM-004] aggiunto riepilogo copertura giornaliera e fasce orarie in ManagerPlannerView`), pushato su `origin/feature/SM-004-riepilogo-copertura-planner`.
- **Stato:** `COMPLETATO`

---

## Backlog / Proposte Rimandate

*(Nessuna proposta rimandata, rifiutata o bloccata al momento dell'avvio.)*

---

## Stato Temporale Ciclo Autonomo Continuo

| Ciclo | Avvio | Chiusura | Esito / Stato | Commit |
|---|---|---|---|---|
| `SM-001` | `2026-12-13T23:55:34+01:00` | `2026-12-14T00:02:47+01:00` | `COMPLETATO` | `37f0a2b75853e6785d24b3ef91ad6503609d9410` + `e5d1bc1a7e1036b833380b90f7459878df779d8d` |
| `SM-002` | `2026-12-14T00:55:46+01:00` | `2026-12-14T01:04:31+01:00` | `COMPLETATO` | `2849fbb88635334cdc7a51bda7e1c0a3e07b8281` + `a125460bbccc8c4109973e6b93697b7f77c8ac71` |
| `SM-003` | `2026-12-14T01:56:01+01:00` | `2026-12-14T02:03:48+01:00` | `COMPLETATO` | `7b3ac6707a7dd1a32eaea81787136b57134195ca` (+ log su `feature/SM-003-preverifica-revisioni-manager`) |
| `SM-004` | `2026-12-14T02:56:11+01:00` | `2026-12-14T03:03:51+01:00` | `COMPLETATO` | `e91b7c56d2b97106790d01f3f867fac4e65fc744` (+ log su `feature/SM-004-riepilogo-copertura-planner`) |
| `SM-005` | `2026-12-14T03:56:11+01:00` *(pianificato minimo)* | — | `IN ATTESA FINESTRA 60 MIN` | — |
