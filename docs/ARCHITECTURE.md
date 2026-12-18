# Architettura e Decisioni Tecniche — ShiftManager

> **Razionale del documento**
> - **Contesto:** Guida tecnica di riferimento per comprendere e raccontare (in corsi, talk e articoli) le scelte ingegneristiche reali dietro **ShiftManager**, costruito secondo la disciplina `cipo-dev`.
> - **Assunzioni chiave:** Architettura client-to-Supabase diretta senza backend custom intermedio; PostgreSQL 17 su Supabase Cloud (`eu-central-1`); frontend `React 19 + TypeScript strict + Vite` su Vercel.
> - **Trade-off principali:** Affidare invarianti e autorizzazioni al motore PostgreSQL riduce drasticamente codice boilerplate e costi di esercizio, richiedendo in cambio disciplina rigorosa su RLS, trigger di guardia e vincoli differibili.

---

## 1. Perché Supabase + PostgreSQL invece di un backend custom

La prima versione legacy del progetto era basata su Blazor WASM + ASP.NET Server + Shared + SignalR: tre progetti, DTO duplicati e complessità real-time non necessaria per una griglia turni settimanale.

Con la rifondazione:
- **Zero layer ridondanti:** `@supabase/supabase-js` dialoga direttamente con PostgREST + Supabase Auth.
- **Unico punto di verità:** le regole critiche (no sovrapposizioni, riposo minimo 11h, tetto ore, permessi orari, scambi atomici) non vivono solo in codice applicativo aggirabile, ma dentro il database stesso.
- **Replicabilità didattica gratuita:** chiunque può clonare il repo ed eseguire `supabase/schema.sql`, `seed.sql` e `verify.sql` su un progetto Supabase Cloud gratuito in pochi minuti.

### Trade-off espliciti di questa scelta
- **Onboarding senza `service_role`:** dal browser un Manager non può chiamare `auth.admin.createUser()` senza introdurre una Edge Function con chiave privilegiata. Scelta v1: registrazione autonoma dell'utente con `is_active = false` di default nel trigger `private.handle_new_user()`, bloccato lato RLS finché un Manager non abilita l'account.

---

## 2. Database come autorità sugli invarianti

### A. Nessuna sovrapposizione (`EXCLUDE USING gist`)
La tabella `public.shifts` definisce:
```sql
constraint shifts_no_overlap_excl exclude using gist (
  employee_id with =,
  tstzrange(starts_at, ends_at, '[)') with &&
) deferrable initially deferred
```
L'intervallo semi-aperto `'[)'` permette turni adiacenti (es. `08:00–16:00` e `16:00–24:00` se il riposo fosse consentito) senza considerare l'estremo coincidente una sovrapposizione.

### B. Perché i vincoli sono `DEFERRABLE INITIALLY DEFERRED`
Immagina uno **scambio 1:1** tra Giulia (Giovedì `14:00–22:00`) e Luca (Giovedì `10:00–18:00`). I due orari si sovrappongono. Se i vincoli fossero `IMMEDIATE` per singola riga, nessun aggiornamento sequenziale potrebbe mai trasferire il turno di Giulia a Luca senza scontrarsi temporaneamente con il turno ancora assegnato a Luca.

Dichiarando `DEFERRABLE INITIALLY DEFERRED` sia `shifts_no_overlap_excl` sia il constraint trigger `trg_validate_shift_rules`:
1. La RPC `public.review_shift_swap` riassegna entrambi i turni in un **unico `UPDATE ... CASE id`**;
2. Chiama esplicitamente `SET CONSTRAINTS ALL IMMEDIATE;` alla fine della funzione;
3. PostgreSQL verifica tutti gli invarianti sullo **stato finale** della coppia di turni: se anche uno solo viola riposo minimo, tetto settimanale o ferie, l'intera transazione esegue rollback atomico.

### C. Prevenzione Deadlock negli scambi (`ORDER BY id FOR UPDATE`)
In uno scambio concurrente tra due richieste che coinvolgono gli stessi due dipendenti/turni in ordine inverso, acquisire lock in ordine arbitrario causerebbe deadlock.
In `review_shift_swap`:
- Prima si acquisisce il lock sulla richiesta (`FOR UPDATE`);
- Poi si bloccano i profili coinvolti in **ordine crescente di UUID** (`ORDER BY id FOR UPDATE`);
- Poi si bloccano i turni coinvolti in **ordine crescente di UUID** (`ORDER BY id FOR UPDATE`).
In più, `validate_shift_rules()` esegue `SELECT ... FROM public.profiles WHERE id = NEW.employee_id FOR UPDATE`, serializzando le assegnazioni di turni per uno stesso dipendente contro race condition su monte ore o riposo minimo.

### D. Permessi orari e date pure
- Ferie e indisponibilità usano colonne `DATE` pure (`start_date`, `end_date`) disaccoppiate dai fusi orari.
- I permessi su singola giornata (`start_date = end_date`) possono specificare `start_time` / `end_time` (`TIME`). In PostgreSQL, `validate_shift_rules()` e `validate_unavailability_approval()` usano `tstzrange((start_date + start_time) at time zone 'Europe/Rome', ...)` per bloccare solo i turni che intersecano realmente la fascia oraria richiesta.

---

## 3. Sicurezza RLS reale e Zero `SECURITY DEFINER` in `public`

L'audit automatico tramite Supabase Advisors ha guidato tre scelte strutturali precise:

1. **Estensione in `extensions`:** `btree_gist` è installata nello schema `extensions` e non in `public`.
2. **Privacy profili con `public.team_directory` (senza `SECURITY DEFINER` esposti):**
   - `public.profiles` contiene `email` e soglie contrattuali (`contract_weekly_hours`, `max_weekly_hours`, `min_rest_hours`), quindi la RLS permette la lettura solo al diretto interessato o a un Manager.
   - I colleghi hanno comunque bisogno di nome, reparto e mansione per la griglia e gli scambi. Al posto di una funzione `SECURITY DEFINER` esposta in `public` (che attiva il lint `0029`), il database mantiene una tabella read-only `public.team_directory` sincronizzata dal trigger `private.sync_team_directory()` (isolato nello schema `private`, non esposto da PostgREST).
3. **Tutte le RPC esposte sono `SECURITY INVOKER`:**
   - `respond_to_shift_swap`, `claim_open_shift_swap`, `review_shift_swap`, `review_unavailability`, `deactivate_employee`, `copy_previous_week_shifts` girano tutte con i permessi dell'utente autenticato.
   - Le transizioni di stato ammesse ai dipendenti su `shift_swap_requests` sono blindate sia dalle policy `USING`/`WITH CHECK` sia dal trigger `BEFORE UPDATE` `private.guard_swap_update()`, che impedisce qualsiasi modifica diretta di campi riservati o stati finali (`approved`/`rejected`).
4. **Difesa da `user_metadata` modificabili:** `private.handle_new_user()` ignora qualsiasi claim di ruolo proveniente dal client e forza sempre `app_role = 'employee'` e `is_active = false`.

---

## 4. Architettura Frontend (`web/`)

### Validazione ai confini e zero `any`
`tsconfig.json` abilita `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `noUnusedLocals: true`.
- Nessun `as T` cieco sui dati provenienti da Supabase o `import.meta.env`: `src/lib/validation.ts` espone decoder runtime espliciti (`decodeProfile`, `decodeShift`, `decodeUnavailability`, `decodeSwapRequest`, ecc.) che verificano tipi, enum e formato `TIME` prima che i dati entrino nello stato React.

### Result Pattern & Error Mapper
Ogni servizio in `src/services/*` restituisce `Promise<Result<T, AppError>>`.
- `src/lib/errors.ts` traduce i codici PostgreSQL (`23P01`, `42501`, `23505`, `P0002`) e gli errori di dominio (`REST_PERIOD_VIOLATION`, `WEEKLY_HOURS_EXCEEDED`, `UNAVAILABILITY_CONFLICT`, `REVIEW_NOTE_REQUIRED`, ecc.) in messaggi operativi chiari per l'utente.

### Resilienza di rete e cancellazioni
`src/lib/supabase.ts` avvolge `fetch` con un `AbortController` combinato che impone un timeout massimo di `15 secondi` su ogni operazione e propaga i segnali `.abortSignal(signal)` su tutte le query e RPC, evitando aggiornamenti di stato dopo unmount o cambio vista.

### Design System `Obsidian Ops` & Freschezza Dati
- CSS moderno nativo con variabili semantiche scure ad alto contrasto (`web/src/index.css`), cifre tabellari (`tabular-nums`), zero librerie UI pesanti, zero emoji.
- **No real-time (fuori scope):** aggiornamento deterministico all'apertura, su ritorno alla tab (`visibilitychange`), dopo ogni mutazione, su pulsante manuale *Aggiorna* e tramite pull-to-refresh touch su smartphone.

### Pre-validazioni live non bloccanti
Moduli puri senza side-effect affiancano l'utente prima della mutazione o della revisione, lasciando sempre a **PostgreSQL** la decisione finale sugli invarianti:
- `src/lib/shiftChecks.ts` — durata, monte ore settimanale, sovrapposizioni `[)`, riposo minimo e assenze/permessi orari `Europe/Rome` in `ShiftModal`.
- `src/lib/swapChecks.ts` — compatibilità e impatto ore sulle proposte e sulla bacheca aperta lato Dipendente.
- `src/lib/managerReviewChecks.ts` — pre-verifica bilaterale sugli scambi e conflitti `SHIFTS_EXIST_IN_PERIOD` sulle assenze lato Manager.
- `src/lib/unavailabilityChecks.ts` — rilevazione sovrapposizioni e turni esistenti durante la compilazione di ferie/permessi.
- `src/lib/copyWeekChecks.ts` — anteprima DST-safe della copia settimana precedente e normalizzazione dei motivi di skip.
- `src/lib/plannerCoverage.ts` — copertura giornaliera, fasce `M/P/N`, assenze deduplicate e giorni scoperti.
- `src/lib/teamManagement.ts` — conteggio impatti `ON DELETE SET NULL`, validazione cataloghi e filtri team.
- `src/lib/requestHistory.ts` — ricerca testuale e filtri esito/categoria sullo storico richieste lato Manager.

### Accessibilità WCAG 2.1 AA, Export sicuri e Code-Splitting
- **Accessibilità (`src/lib/a11y.ts` + `src/components/ui.tsx`):** focus trap e ripristino focus sulle modali, protezione `closeDisabled` su operazioni `busy`, `aria-labelledby`, roving `tabIndex` con frecce tastiera su `.day-strip`, Skip Link `#main-content` e label `.sr-only` sui badge.
- **Export sicuri & Stampa:** export calendario `.ics` conforme a RFC 5545 (`src/lib/icsExport.ts`), export CSV consuntivo ore (`src/lib/csvExport.ts`, UTF-8 con BOM, `;`, CRLF) con sanitizzazione anti-Formula Injection (`=`, `+`, `-`, `@`, `\t`, `\r`) e foglio di stile `@media print` A4 landscape (`src/index.css`).
- **Code-Splitting:** caricamento on-demand di viste e modali pesanti tramite `React.lazy` + `Suspense` (`src/App.tsx`) e suddivisione dei vendor con `manualChunks` (`vite.config.ts`: `vendor-supabase`, `vendor-react`, `vendor-icons`).

---

## 5. Verifica SQL, Test Unitari & Igiene OneDrive

- `supabase/verify.sql` verifica **10 scenari** reali in transazione `BEGIN ... ROLLBACK` (4 invarianti sui turni, richieste duplicate + nota rifiuto obbligatoria, flusso 2-step + scambio 1:1 atomico, bacheca aperta + doppio claim bloccato, disattivazione sicura + protezione ultimo Manager, test negativi RLS per Dipendente attivo e utente `in attesa`).
- Su Windows + OneDrive, `scripts/verify-web.ps1` copia i sorgenti `web/` in `%TEMP%` per eseguire `npm ci`, `tsc --noEmit`, la suite di test unitari **Vitest 5** (`vitest run`, ambiente Node: `14` file, `102` test) e `vite build`, mantenendo la cartella sincronizzata libera da `node_modules/` e `dist/`.
