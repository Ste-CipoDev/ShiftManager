# STATUS: ShiftManager

**Fase:** sviluppo
**Aggiornato:** 2026-12-11
**Prossimo passo:** Provisioning progetto Supabase Cloud (Task #4) e applicazione/verifica degli script SQL (`schema.sql`, `seed.sql`, `verify.sql`).

## Task

| # | Task | Stato | Priorità | Scadenza | Note |
|---|---|---|---|---|---|
| 1 | Re-interview completo (obiettivi, stack, architettura) e redazione `PRD.md` | fatto | alta | — | PRD confermato il 2026-12-10 |
| 2 | Bonifica stato Git e rimozione legacy Blazor WASM | fatto | media | — | Eliminati legacy e vecchio `.git/`; inizializzato nuovo repo `main` pulito con `.gitignore` e `AGENTS.md` locale |
| 3 | Progettazione e stesura DB PostgreSQL (`supabase/schema.sql`, RLS, RPC ACID, `seed.sql`) | fatto | alta | — | Creati `supabase/schema.sql`, `supabase/seed.sql` e `supabase/verify.sql` (no-overlap GIST, 11h/48h D.Lgs. 66/2003, RLS, RPC `FOR UPDATE`) |
| 4 | Provisioning progetto Supabase Cloud (piano gratuito) e applicazione schema | todo | alta | — | Configurazione progetto, applicazione SQL e verifica utenti demo |
| 5 | Sviluppo Frontend `web/` (React + TypeScript + Vite + `vercel.json`) | todo | alta | — | Standard `cipo-dev` (zero `any`, validazione runtime, `AbortSignal`, Result pattern) |
| 6 | Push su nuovo repo GitHub, deploy Vercel, test E2E e `README.md` didattico | todo | media | — | Verifica flussi Manager/Dipendente e vincoli DB end-to-end |

Stato: todo, in corso, bloccato, fatto, annullato. Priorità: alta, media, bassa.
Nelle note: il contesto che serve a eseguire il task (comandi, path, numeri, ipotesi già scartate).

## Blocchi

- Nessun blocco : -
