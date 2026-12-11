# ShiftManager

Applicazione web operativa per la gestione dei turni multi-reparto e, al tempo stesso, repository di riferimento pragmatico (`cipo-dev`) dove **PostgreSQL è l'autorità assoluta** sugli invarianti di business e sulla sicurezza dei dati.

```text
Browser (React 19 + TypeScript strict + Vite su Vercel)
        │
        ▼  HTTPS + JWT Supabase Auth (publishable key lato client)
Supabase Cloud (PostgreSQL 17 · RLS · Trigger · RPC SECURITY INVOKER)
```

---

## Funzionalità principali

### Ruolo Manager (`app_role = 'manager'`)
- **Pianificazione settimanale (ISO Lunedì–Domenica, `Europe/Rome`):** matrice desktop `Dipendenti × 7 giorni` con colonna ore assegnate/contrattuali/massime e agenda giornaliera mobile.
- **Inserimento rapido:** click diretto su cella per creare un turno precompilato, preset orari (`Mattina 08–16`, `Pomeriggio 14–22`, `Notte 22–06`, orario libero), ruolo operativo opzionale e **Copia settimana precedente** con report dei turni saltati per vincoli.
- **Revisione richieste:** approvazione e rifiuto (`review_note` obbligatoria sul rifiuto) di ferie, permessi, indisponibilità e cambi turno già confermati dai colleghi.
- **Team & Organizzazione:** attivazione nuovi account registrati (`in attesa`), gestione reparti e ruoli operativi, configurazione doppia soglia ore (`contract_weekly_hours` + `max_weekly_hours`) e disattivazione atomica (`deactivate_employee`) che rimuove i soli turni futuri preservando lo storico.

### Ruolo Dipendente (`app_role = 'employee'`)
- **I miei turni (mobile-first):** prossimo turno in programma, conteggio ore settimanali, agenda personale e riepilogo degli ultimi esiti con eventuale motivazione del Manager.
- **Pianificazione team:** vista di reparto e copertura settimanale in sola lettura (privacy garantita: nessuna esposizione di email o soglie contrattuali dei colleghi).
- **Ferie, permessi e indisponibilità:** ferie e indisponibilità a giornate intere (`DATE`); permessi su giornata singola anche con **fascia oraria opzionale** (`TIME`); modifica e annullamento su richieste `pending`.
- **Cambi turno a 2 step e bacheca aperta:** proposta di scambio 1:1 o cessione mirata (`pending_colleague` → risposta collega → `pending_manager` → approvazione Manager) oppure pubblicazione in bacheca `open` (*Mi propongo*).

---

## Invarianti garantiti dal Database (e nota normativa)

Indipendentemente da ciò che invia il client, PostgreSQL blocca alla radice:
1. **Nessuna sovrapposizione** sullo stesso dipendente (`shifts_no_overlap_excl`, `EXCLUDE USING gist` `DEFERRABLE`).
2. **Durata massima singolo turno:** `13 ore`.
3. **Riposo minimo consecutivo:** almeno `min_rest_hours` configurato per dipendente (default e minimo `11 ore`).
4. **Tetto ore settimanali:** somma settimanale (Lunedì–Domenica `Europe/Rome`) `<= max_weekly_hours` (configurabile fino a `48 ore`). Convenzione notturni: i turni a cavallo di mezzanotte sono contabilizzati nella settimana di `starts_at`.
5. **Coerenza bidirezionale assenze/turni:** nessun turno su ferie o fasce di permesso approvate; nessuna approvazione di assenze in conflitto con turni esistenti; nessuna richiesta duplicata/sovrapposta.
6. **Scambio 1:1 atomico (`review_shift_swap`):** lock ordinati per UUID (`ORDER BY id FOR UPDATE`) anti-deadlock, riassegnazione in un singolo `UPDATE` e verifica immediata dei vincoli differibili.

> **Nota normativa:** le soglie predefinite (`11 ore` di riposo minimo, `48 ore` max settimanali, `13 ore` max per turno) prendono a riferimento i parametri generali del **D.Lgs. 66/2003**, ma **non costituiscono certificazione automatica di conformità legale**. L'applicazione effettiva dipende da CCNL, periodi di riferimento multi-settimanali, lavoro notturno e deroghe settoriali che vanno verificati con un consulente giuslavorista.

---

## Struttura del repository

```text
ShiftManager/
├── supabase/
│   ├── schema.sql                  # Schema canonico completo v2.1 (eseguibile da zero)
│   ├── migrations/                 # Migrazioni incrementali storiche
│   ├── seed.sql                    # Dataset demo idempotente (5 utenti, reparti, turni, swap)
│   └── verify.sql                  # Suite di 10 test invarianti + RLS in transazione ROLLBACK
├── web/
│   ├── src/
│   │   ├── lib/                    # env, supabase (timeout+AbortSignal), validation, errors, dates, Result
│   │   ├── services/               # Accesso dati tipizzato (auth, team, shifts, unavailabilities, swaps)
│   │   ├── hooks/                  # useAuth, useRefreshSignals (visibilitychange + pull-to-refresh)
│   │   ├── components/             # Design System Obsidian Ops + modali operative
│   │   └── views/                  # Viste Manager, Dipendente, Auth e Account in attesa
│   ├── .env.example                # Variabili pubbliche richieste
│   └── vercel.json                 # Rewrite SPA + header di sicurezza HTTP (CSP, HSTS, X-Frame-Options)
├── scripts/
│   └── verify-web.ps1              # Build, typecheck e test Vitest in %TEMP% fuori da OneDrive
├── docs/
│   └── ARCHITECTURE.md             # Approfondimento decisionale e tecnico per corsi/talk
├── AGENTS.md                       # Regole operative e igiene OneDrive
└── PRD.md                          # Documento di prodotto e requisiti confermati
```

---

## Avvio rapido e replica da zero (< 10 minuti)

### 1. Configurazione Database (Supabase Cloud piano gratuito)
1. Crea un nuovo progetto gratuito su [Supabase](https://supabase.com/).
2. Nel **SQL Editor** del progetto esegui in ordine:
   - [supabase/schema.sql](supabase/schema.sql) (crea estensione `btree_gist` in `extensions`, tabelle, trigger, RLS e RPC `SECURITY INVOKER`).
   - [supabase/seed.sql](supabase/seed.sql) *(opzionale per dati demo)* — carica 3 reparti, 4 ruoli, 13 turni, assenze e richieste pronte.
   - [supabase/verify.sql](supabase/verify.sql) *(opzionale, dopo `seed.sql`)* — esegue 10 test invarianti e RLS dentro `BEGIN ... ROLLBACK`.
3. In **Authentication → Password Security** abilita *Leaked Password Protection* (HaveIBeenPwned).

### Credenziali create da `supabase/seed.sql`
| Ruolo | Email | Password | Stato |
|---|---|---|---|
| Manager | `manager@shiftmanager.demo` | `DemoManager123!` | Attivo (`40h / 48h`) |
| Dipendente (Cassa) | `giulia@shiftmanager.demo` | `DemoStaff123!` | Attivo (`40h / 48h`) |
| Dipendente (Magazzino) | `luca@shiftmanager.demo` | `DemoStaff123!` | Attivo (`40h / 48h`) |
| Part-time (Sala) | `sara@shiftmanager.demo` | `DemoStaff123!` | Attivo (`24h / 36h`) |
| Auto-registrato | `nuovo@shiftmanager.demo` | `DemoStaff123!` | In attesa (`is_active = false`) |

### 2. Configurazione Frontend (`web/`)
Copia `web/.env.example` in `web/.env` (escluso da Git) e imposta:
```env
VITE_SUPABASE_URL=https://<TUO_PROJECT_REF>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<TUA_PUBLISHABLE_KEY>
```

#### Igiene OneDrive (Windows) vs ambiente standard
Se il repository è sincronizzato in OneDrive, non eseguire `npm install` dentro `web/` (creerebbe `node_modules/` in cartella cloud). Usa lo script dedicato che copia i sorgenti in `%TEMP%` ed esegue installazione, typecheck, test e build:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\verify-web.ps1"
```
Fuori da OneDrive puoi eseguire direttamente dentro `web/`:
```bash
npm ci
npm run typecheck
npm run test
npm run build
npm run dev
```

---

## Deploy su Vercel
1. Collega il repository GitHub su Vercel impostando **Root Directory** = `web` e Framework Preset = `Vite`.
2. Aggiungi le Environment Variables `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Ogni push su `main` pubblica automaticamente l'app con gli header di sicurezza definiti in `web/vercel.json`.

Per l'approfondimento su trade-off, prevenzione deadlock, policy RLS e pattern TypeScript, leggi [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
