# STATUS: ShiftManager

**Fase:** test
**Aggiornato:** 2026-12-11
**Prossimo passo:** Collegare Vercel al repository GitHub (Root Directory `web`) ed eseguire la verifica E2E live nel browser (desktop e smartphone).

## Task

| # | Task | Stato | Priorità | Scadenza | Note |
|---|---|---|---|---|---|
| 1 | Re-interview completo (obiettivi, stack, architettura) e redazione `PRD.md` | fatto | alta | — | PRD v2 riscritto integralmente dopo `/grill-me` (20 decisioni) e confermato il 2026-12-11 |
| 2 | Bonifica stato Git e rimozione legacy Blazor WASM | fatto | media | — | Eliminati legacy e vecchio `.git/`; inizializzato nuovo repo `main` pulito con `.gitignore` e `AGENTS.md` locale |
| 3 | Progettazione e stesura DB PostgreSQL (`supabase/schema.sql`, RLS, RPC ACID, `seed.sql`) | fatto | alta | — | Schema canonico v2.1 (`departments`, `operational_roles`, `team_directory`, permessi orari, 2-step swap + `open`, zero `SECURITY DEFINER` in `public`) |
| 4 | Provisioning progetto Supabase Cloud (piano gratuito) e applicazione schema | fatto | alta | — | `LinkedInScraper` in pausa; progetto `ShiftManager` (`xjrtrwokycmqjquvlwmo`, `eu-central-1`); `verify.sql` 10/10 passati; 0 warning SQL security e 0 FK non indicizzate |
| 5 | Sviluppo Frontend `web/` (React + TypeScript + Vite + `vercel.json`) | fatto | alta | — | `npm ci`, `tsc --noEmit` (0 errori), `vitest run` (13/13) e `vite build` superati in `%TEMP%` via `scripts/verify-web.ps1`; `web/node_modules=False`, `web/dist=False` |
| 6 | Push su nuovo repo GitHub, deploy Vercel, test E2E e `README.md` didattico | in corso | media | — | `README.md`, `docs/ARCHITECTURE.md` e push su `Ste-CipoDev/ShiftManager` completati; resta deploy Vercel + verifica E2E browser live |

Stato: todo, in corso, bloccato, fatto, annullato. Priorità: alta, media, bassa.
Nelle note: il contesto che serve a eseguire il task (comandi, path, numeri, ipotesi già scartate).

## Blocchi

- Nessun blocco : -
