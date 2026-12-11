# STATUS: ShiftManager

**Fase:** sviluppo
**Aggiornato:** 2026-12-11
**Prossimo passo:** Realizzare il Frontend `web/` (Task #5 — React + TypeScript strict + Vite + Obsidian Ops + test unitari + `scripts/verify-web.ps1`).

## Task

| # | Task | Stato | Priorità | Scadenza | Note |
|---|---|---|---|---|---|
| 1 | Re-interview completo (obiettivi, stack, architettura) e redazione `PRD.md` | fatto | alta | — | PRD v2 riscritto integralmente dopo `/grill-me` (20 decisioni) e confermato il 2026-12-11 |
| 2 | Bonifica stato Git e rimozione legacy Blazor WASM | fatto | media | — | Eliminati legacy e vecchio `.git/`; inizializzato nuovo repo `main` pulito con `.gitignore` e `AGENTS.md` locale |
| 3 | Progettazione e stesura DB PostgreSQL (`supabase/schema.sql`, RLS, RPC ACID, `seed.sql`) | fatto | alta | — | Schema canonico v2.1 (`departments`, `operational_roles`, `team_directory`, permessi orari, 2-step swap + `open`, zero `SECURITY DEFINER` in `public`) |
| 4 | Provisioning progetto Supabase Cloud (piano gratuito) e applicazione schema | fatto | alta | — | `LinkedInScraper` in pausa; progetto `ShiftManager` (`xjrtrwokycmqjquvlwmo`, `eu-central-1`); `verify.sql` 10/10 passati; 0 warning SQL security e 0 FK non indicizzate |
| 5 | Sviluppo Frontend `web/` (React + TypeScript + Vite + `vercel.json`) | in corso | alta | — | Design System `Obsidian Ops`, validazione runtime, Result pattern, `AbortSignal`, test Vitest e verifica OneDrive-safe via `scripts/verify-web.ps1` |
| 6 | Push su nuovo repo GitHub, deploy Vercel, test E2E e `README.md` didattico | todo | media | — | Verifica flussi Manager/Dipendente e vincoli DB end-to-end + guida architetturale |

Stato: todo, in corso, bloccato, fatto, annullato. Priorità: alta, media, bassa.
Nelle note: il contesto che serve a eseguire il task (comandi, path, numeri, ipotesi già scartate).

## Blocchi

- Nessun blocco : -
