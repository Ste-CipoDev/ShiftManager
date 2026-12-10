# Istruzioni Operative Agente: ShiftManager

## 1. Riferimenti Globali & Git
- Riferimento vincolante alle regole globali di workspace e di sviluppo: `../../AGENTS.md` e `../../_system/rules/cipo-dev.md`.
- **Tutti i messaggi di commit devono essere scritti rigorosamente in lingua italiana** in formato Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`, `docs:`).
- In questo file e nella documentazione di progetto usare **sempre percorsi relativi** (mai path assoluti legati a un utente Windows).

---

## 2. Workflow Web (`web/`) — OneDrive + Vercel
La cartella di progetto vive in OneDrive per essere condivisa tra postazioni diverse, mentre compilazione e distribuzione Web sono delegate alla pipeline **GitHub → Vercel**.

1. **Divieto di `node_modules/` e `dist/` permanenti su OneDrive:**
   - **Vietato mantenere** `node_modules/`, `dist/`, `dist-ssr/` o artefatti di build dentro `web/` su OneDrive: generano migliaia di file soggetti a disidratazione e blocchi cloud (`os error 389`).
   - Se è necessario eseguire `npm install`, `tsc --noEmit`, `vite build` o test locali di verifica, operare su una copia temporanea fuori da OneDrive (es. sotto la directory temporanea di sistema `%TEMP%`) senza lasciare artefatti nella cartella sincronizzata.
   - Verificare sempre che `.gitignore` continui a escludere `node_modules/`, `dist/`, `dist-ssr/`, `.env` e `.env.*` (preservando `.env.example`).

2. **Blocco immediato su file solo-cloud:**
   - Se uno qualsiasi dei file necessari al task risulta solo-cloud e illeggibile su OneDrive (`The cloud operation was unsuccessful` o errore equivalente), fermarsi immediatamente e segnalare l'elenco esatto dei file inaccessibili senza procedere per supposizioni.

3. **Standard TypeScript & Onestà sui Controlli:**
   - Applicare rigorosamente `../../_system/rules/cipo-dev.md` (`strict: true`, zero `any`, zero type casting ciechi `as T` su I/O esterno, validazione runtime ai confini, Result pattern per errori di business, `AbortSignal` con timeout).
   - Non dichiarare mai come eseguiti `vite build`, typecheck o test se non sono stati effettivamente eseguiti e osservati.

4. **Deploy Web:**
   - Il push su `origin main` (quando richiesto) attiva automaticamente su Vercel installazione delle dipendenze, `vite build` e deploy in produzione.

---

## 3. Database & Integrità (`supabase/`)
- **Target infrastrutturale:** **Supabase Cloud (piano gratuito)**, scelto per massimizzare la replicabilità didattica dello stack (`supabase/schema.sql` e `supabase/seed.sql` versionati nel repository).
- **Vincoli di dominio nativi in PostgreSQL:**
  - Nessuna sovrapposizione oraria sui turni dello stesso dipendente.
  - Riposo minimo consecutivo di **11 ore** tra turni (ex D.Lgs. 66/2003).
  - Tetto massimo di **48 ore** settimanali per dipendente (incluso straordinario ex D.Lgs. 66/2003).
- **Sicurezza e transazioni ACID:**
  - Policy RLS rigorose per separazione **Manager** vs **Dipendente**.
  - Funzioni RPC di cambio turno atomiche con locking esplicito (`FOR UPDATE`).
  - Ogni funzione `SECURITY DEFINER` deve impostare `SET search_path = ''` e permessi minimi (`REVOKE`/`GRANT`).

---

## 4. Stato e Memoria di Progetto
- Mantenere costantemente allineati `STATUS.md` (fase, task aperti, prossimo passo) e `MEMORY.md` (decisioni tecniche e razionale datato) nella root di progetto, secondo `../../AGENTS.md`.
