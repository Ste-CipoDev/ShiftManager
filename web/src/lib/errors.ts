import type { AppError, DomainErrorCode } from '../types/domain';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readStringProp(record: Record<string, unknown>, key: string): string {
  const val = record[key];
  return typeof val === 'string' ? val : '';
}

function makeError(code: DomainErrorCode, message: string, detail?: string): AppError {
  return detail ? { code, message, detail } : { code, message };
}

export function isAbortLikeError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  if (isRecord(error)) {
    const name = readStringProp(error, 'name');
    const msg = readStringProp(error, 'message');
    if (name === 'AbortError') {
      return true;
    }
    if (msg.toLowerCase().includes('aborted') && !msg.toLowerCase().includes('timeout')) {
      return true;
    }
  }
  return false;
}

export function mapUnknownError(error: unknown, fallback = 'Operazione non riuscita.'): AppError {
  if (error instanceof DOMException) {
    if (error.name === 'TimeoutError') {
      return makeError(
        'TIMEOUT',
        'La richiesta ha impiegato troppo tempo. Verifica la connessione e riprova.',
        error.message,
      );
    }
    if (error.name === 'AbortError') {
      return makeError('ABORTED', 'Richiesta annullata.', error.message);
    }
  }

  if (isRecord(error)) {
    const code = readStringProp(error, 'code');
    const rawMsg = readStringProp(error, 'message');
    const details = readStringProp(error, 'details');
    const hint = readStringProp(error, 'hint');
    const combined = `${code} ${rawMsg} ${details} ${hint}`;

    if (readStringProp(error, 'name') === 'TimeoutError' || rawMsg.includes('Timeout richiesta')) {
      return makeError(
        'TIMEOUT',
        'Tempo massimo di attesa superato (15s). Riprova tra qualche istante.',
        rawMsg,
      );
    }

    if (isAbortLikeError(error)) {
      return makeError('ABORTED', 'Operazione annullata.', rawMsg);
    }

    // Errori di dominio specifici del database ShiftManager
    if (code === '23P01' || combined.includes('shifts_no_overlap_excl')) {
      return makeError(
        'OVERLAP',
        'Il turno si sovrappone a un altro turno già assegnato allo stesso dipendente.',
        rawMsg,
      );
    }

    if (combined.includes('shifts_max_duration')) {
      return makeError(
        'MAX_SHIFT_DURATION',
        'La durata massima di un singolo turno è di 13 ore.',
        rawMsg,
      );
    }

    if (combined.includes('REST_PERIOD_VIOLATION')) {
      return makeError(
        'REST_VIOLATION',
        'Riposo minimo consecutivo insufficiente rispetto a un turno adiacente (minimo 11 ore).',
        rawMsg,
      );
    }

    if (combined.includes('WEEKLY_HOURS_EXCEEDED')) {
      return makeError(
        'WEEKLY_HOURS_EXCEEDED',
        'Assegnazione bloccata: supera il tetto massimo di ore settimanali configurato per il dipendente.',
        rawMsg,
      );
    }

    if (combined.includes('UNAVAILABILITY_CONFLICT')) {
      return makeError(
        'UNAVAILABILITY_CONFLICT',
        'Il dipendente ha ferie, permessi o indisponibilità approvate in questo periodo.',
        rawMsg,
      );
    }

    if (combined.includes('SHIFTS_EXIST_IN_PERIOD')) {
      return makeError(
        'SHIFTS_EXIST_IN_PERIOD',
        'Esistono già turni assegnati nelle date o nella fascia oraria selezionata. Rimuovili o sostituiscili prima di approvare.',
        rawMsg,
      );
    }

    if (combined.includes('UNAVAILABILITY_OVERLAP')) {
      return makeError(
        'UNAVAILABILITY_OVERLAP',
        'Esiste già una richiesta pendente o approvata che si sovrappone a questo periodo.',
        rawMsg,
      );
    }

    if (combined.includes('unavailabilities_max_span')) {
      return makeError(
        'VALIDATION',
        "L'intervallo tra data di inizio e fine non può superare 60 giorni (massimo 61 giorni di calendario).",
        rawMsg,
      );
    }

    if (combined.includes('REVIEW_NOTE_REQUIRED')) {
      return makeError(
        'REVIEW_NOTE_REQUIRED',
        'Inserisci una motivazione esplicita per rifiutare la richiesta.',
        rawMsg,
      );
    }

    if (combined.includes('LAST_ACTIVE_MANAGER')) {
      return makeError(
        'LAST_ACTIVE_MANAGER',
        "Impossibile disattivare l'unico Manager attivo rimasto.",
        rawMsg,
      );
    }

    if (combined.includes('idx_swap_one_active_per_shift')) {
      return makeError(
        'DUPLICATE_ACTIVE_SWAP',
        'Questo turno ha già una richiesta di cambio o cessione attiva.',
        rawMsg,
      );
    }

    if (combined.includes('STALE_SWAP_REQUEST') || combined.includes('INVALID_STATE')) {
      return makeError(
        'STALE_STATE',
        'Lo stato della richiesta o dei turni è cambiato nel frattempo. Aggiorna i dati e verifica.',
        rawMsg,
      );
    }

    if (combined.includes('SELF_CLAIM_FORBIDDEN')) {
      return makeError(
        'SELF_CLAIM_FORBIDDEN',
        'Non puoi candidarti per rilevare un tuo stesso turno.',
        rawMsg,
      );
    }

    if (combined.includes('EMPLOYEE_INACTIVE') || combined.includes('TARGET_EMPLOYEE_INACTIVE')) {
      return makeError(
        'EMPLOYEE_INACTIVE',
        'Operazione non consentita su un dipendente disattivato o in attesa di attivazione.',
        rawMsg,
      );
    }

    if (code === '42501' || combined.includes('FORBIDDEN')) {
      return makeError(
        'FORBIDDEN',
        'Permessi insufficienti per eseguire questa operazione.',
        rawMsg,
      );
    }

    if (code === '23505') {
      return makeError(
        'VALIDATION',
        'Esiste già un elemento con lo stesso nome o identificativo.',
        rawMsg,
      );
    }

    if (code === 'P0002') {
      return makeError(
        'NOT_FOUND',
        'Elemento non trovato o già eliminato.',
        rawMsg,
      );
    }

    if (combined.includes('Invalid login credentials')) {
      return makeError('AUTH', 'Email o password non corretti.', rawMsg);
    }

    if (combined.includes('Email not confirmed')) {
      return makeError('AUTH', 'Conferma prima il tuo indirizzo email per accedere.', rawMsg);
    }

    if (combined.includes('User already registered')) {
      return makeError('AUTH', 'Esiste già un account registrato con questa email.', rawMsg);
    }

    if (rawMsg.includes('Failed to fetch') || rawMsg.includes('NetworkError') || rawMsg.includes('Load failed')) {
      return makeError(
        'NETWORK',
        'Connessione non disponibile. Verifica la rete e riprova.',
        rawMsg,
      );
    }

    if (rawMsg.length > 0) {
      return makeError('UNKNOWN', rawMsg, details || undefined);
    }
  }

  if (error instanceof TypeError) {
    return makeError(
      'NETWORK',
      'Errore di rete durante la comunicazione con il server.',
      error.message,
    );
  }

  if (error instanceof Error) {
    return makeError('UNKNOWN', error.message || fallback);
  }

  return makeError('UNKNOWN', fallback);
}
