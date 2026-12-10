# PRD: ShiftManager

Data: 2026-12-10
Stato: confermato

> **Razionale operativo**
> - **Contesto:** Rifondazione integrale di `ShiftManager` come applicazione web di gestione turni online, usabile ovunque, e al contempo repository di riferimento lineare e leggibile per studenti e sviluppatori (corsi, talk, articoli).
> - **Assunzioni chiave:** Progetto su **Supabase Cloud (piano gratuito)** al posto di un'istanza self-hosted su Hetzner, scelto per massima replicabilità didattica senza gestione VPS mantenendo identica l'architettura `Vercel → Supabase`; deploy Web su Vercel da un nuovo repository GitHub pulito; rigorosa igiene OneDrive (zero `node_modules/` e `dist/` permanenti su OneDrive).
> - **Trade-off principali:** Adozione di Supabase Cloud (PostgreSQL + Auth + RLS + RPC ACID) invece di un backend `.NET 10` custom o di un server Hetzner dedicato per azzerare il boilerplate infrastrutturale, permettere a qualsiasi studente di clonare e replicare lo stack gratuitamente, e dimostrare i vincoli di dominio direttamente sul motore DB (Step 4 della Ladder `cipo-dev`); scelta di `React + TypeScript (Vite)` rispetto a Vanilla JS per mantenere leggibile e manutenibile la griglia turni interattiva e i flussi multi-ruolo.

---

## 1. Problema
La precedente codebase basata su Blazor WASM + SignalR suddivisa in tre progetti (`Turni.Client`, `Turni.Server`, `Turni.Shared`) introduce complessità accidentale (DTO ridondanti, cerimonia client/server, stato real-time superfluo su una griglia turni), accumula `127` anomalie di tracciamento Git (prevalentemente file `.antigravity/` eliminati dal disco ma ancora tracciati) e non rispecchia lo standard produttivo `cipo-dev`. Inoltre, l'impostazione legacy non è né immediatamente fruibile online né adatta come caso studio snello e replicabile in ambito formativo.

---

## 2. Success criteria
1. **Flusso Manager (Core Planner):** il Manager può gestire anagrafica dipendenti/ruoli, pianificare i turni nella griglia settimanale e approvare o rifiutare ferie/indisponibilità e richieste di cambio turno.
2. **Flusso Dipendente (Self-Service):** il Dipendente accede con ruolo isolato via RLS, consulta i propri turni, dichiara indisponibilità/ferie e richiede cambi turno verso colleghi o turni compatibili.
3. **Integrità nativa PostgreSQL:** il database rifiuta in modo deterministico turni sovrapposti sullo stesso dipendente, violazioni del riposo minimo consecutivo (**11 ore** ex D.Lgs. 66/2003) e superamento del tetto settimanale (**48 ore** max incluso straordinario); l'approvazione di un cambio turno avviene tramite funzione RPC transazionale ACID con locking esplicito (`FOR UPDATE`).
4. **Deploy online e sicurezza:** Frontend deployato su Vercel collegato via HTTPS al progetto **Supabase Cloud (piano gratuito)**, protetto da header di sicurezza HTTP in `vercel.json` e policy RLS verificate per ruolo.
5. **Qualità codice `cipo-dev`:** TypeScript in modalità `strict` con zero `any`, zero type casting ciechi (`as T`) su I/O esterno, validazione runtime ai confini, propagazione di `AbortSignal` con timeout sulle chiamate asincrone.
6. **Replicabilità didattica:** nuovo repository GitHub pulito contenente `supabase/schema.sql`, `supabase/seed.sql` e un `README.md` operativo che consenta a uno studente/sviluppatore di replicare e avviare il progetto in meno di 10 minuti.

---

## 3. Scope

**Dentro (MVP v1):**
- **Core Planner:** anagrafica dipendenti e ruoli operativi, griglia turni settimanale, applicazione vincoli reali lato DB (nessuna sovrapposizione oraria, riposo minimo consecutivo di **11 ore** e tetto massimo di **48 ore** settimanali ex D.Lgs. 66/2003).
- **Self-Service & Auth multi-ruolo:** autenticazione Manager vs Dipendente tramite Supabase Auth + RLS, gestione indisponibilità/ferie, flusso completo di richiesta e approvazione cambio turno atomico via RPC SQL.
- **Struttura repository e deploy:**
  - Nuovo repository Git pulito da zero (dopo approvazione del piano di reversibilità).
  - `web/`: Frontend React + TypeScript + Vite + `@supabase/supabase-js` pronto per il deploy su Vercel.
  - `supabase/`: script versionati per schema, policy RLS, funzioni RPC ACID e seed dati demo (`schema.sql`, `seed.sql`).
  - `vercel.json`: header di sicurezza HTTP e routing SPA.
  - `AGENTS.md` locale di progetto per imporre la regola di igiene OneDrive (nessun `node_modules/` o `dist/` persistente in cartella sincronizzata).

**Fuori (esplicitamente):**
- Real-time multi-utente, SignalR o WebSocket per aggiornamento live della griglia.
- Export CSV, Excel, PDF, reportistica avanzata o integrazione buste paga/payroll.
- Generazione automatica dei turni o ottimizzazione tramite AI.
- Multi-tenancy SaaS (gestione di più aziende/organizzazioni isolate).
- App mobile nativa (Android/iOS) o modalità offline-first / PWA complessa.
- Backend applicativo custom separato (.NET, Node.js, ecc.).

---

## 4. Vincoli
- **Standard `cipo-dev` (TypeScript/Web):** `strict: true`, divieto assoluto di `any`, zero `as T` su risposte DB/fetch/env, validazione ai confini di sistema, preferenza per funzioni pure e Result pattern (`Result<T, E>`) per gli errori di business attesi, `AbortSignal` con timeout su I/O asincrono.
- **Integrità dati PostgreSQL:** transazioni ACID esplicite, uso coerente di tipi `DATE` per date di calendario pure e `TIMESTAMPTZ` per istanti/intervalli di turno, funzioni `SECURITY DEFINER` blindate con `SET search_path = ''` e permessi minimi (`REVOKE`/`GRANT`).
- **Igiene OneDrive (stile `Flussio`):** vietato mantenere `node_modules/` o `dist/` nella cartella sincronizzata da OneDrive; build e distribuzione Web delegate alla pipeline GitHub → Vercel (oppure test/build locali eseguiti fuori dal percorso OneDrive).
- **Version Control e Sicurezza:** tutti i messaggi di commit Git rigorosamente in lingua italiana (Conventional Commits: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`); nessun segreto, chiave o credenziale in chiaro nel repository.

---

## 5. Piano
1. **Conferma `PRD.md` e chiusura Open Questions:** validazione esplicita del presente documento da parte di Stefano e definizione dei parametri di dominio e infrastruttura.
2. **Piano di reversibilità e bonifica Git/legacy:** presentazione del piano completo per l'eliminazione diretta di `Turni.*`, `ShiftManager.Tests`, `ShiftManager.slnx`, `.antigravity/`, `.github/` e `.git/` senza backup, attesa di conferma esplicita ("procedi") e inizializzazione del nuovo repository Git pulito.
3. **Progettazione DB PostgreSQL:** stesura di `supabase/schema.sql` (tabelle, vincoli `CHECK`/esclusione, trigger o vincoli per no-overlap/riposo minimo/ore max, policy RLS Manager/Dipendente, RPC atomiche `FOR UPDATE`) e `supabase/seed.sql`.
4. **Provisioning Supabase Cloud:** creazione del progetto su **Supabase Cloud (piano gratuito)** e applicazione verificata di schema, RLS, RPC e seed demo.
5. **Sviluppo Frontend (`web/`):** implementazione lineare in React + TypeScript + Vite (auth multi-ruolo, griglia settimanale, anagrafica, indisponibilità, cambi turno) con `vercel.json` e `AGENTS.md` locale.
6. **Deploy e verifica end-to-end:** push su nuovo repo GitHub, collegamento e deploy su Vercel, test E2E dei flussi Manager/Dipendente e dei vincoli DB, stesura del `README.md` didattico.

---

## 6. Open questions
Tutte le questioni aperte sono state chiuse con le seguenti decisioni definitive:
- **Soglie di default dei vincoli di dominio:** **11 ore** di riposo minimo consecutivo tra turni e **48 ore** massime settimanali per dipendente (incluso straordinario ex D.Lgs. 66/2003).
- **Provisioning Supabase:** utilizzo di **Supabase Cloud (piano gratuito)** al posto di Hetzner per massimizzare la replicabilità didattica dello stack.
- **Gestione file legacy pre-reset:** eliminazione diretta di `Turni.Client`, `Turni.Server`, `Turni.Shared`, `ShiftManager.Tests`, `ShiftManager.slnx`, `.antigravity/`, `.github/` e `.git/` senza archivio di backup esterno, previa approvazione esplicita del piano di reversibilità.
