import { err, ok, type Result } from './result';
import type { AppError } from '../types/domain';

export interface PublicEnv {
  readonly supabaseUrl: string;
  readonly supabasePublishableKey: string;
}

export function readPublicEnv(source: Record<string, unknown> = import.meta.env): Result<PublicEnv, AppError> {
  const rawUrl = source['VITE_SUPABASE_URL'];
  const rawKey = source['VITE_SUPABASE_PUBLISHABLE_KEY'];

  if (typeof rawUrl !== 'string' || typeof rawKey !== 'string') {
    return err({
      code: 'CONFIG_MISSING',
      message:
        'Configurazione Supabase mancante: impostare VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY.',
    });
  }

  const supabaseUrl = rawUrl.trim();
  const supabasePublishableKey = rawKey.trim();

  if (!supabaseUrl.startsWith('https://') && !supabaseUrl.startsWith('http://')) {
    return err({
      code: 'CONFIG_MISSING',
      message: 'VITE_SUPABASE_URL non valido: deve iniziare con https:// o http://.',
    });
  }

  if (supabasePublishableKey.length < 20) {
    return err({
      code: 'CONFIG_MISSING',
      message: 'VITE_SUPABASE_PUBLISHABLE_KEY mancante o non valida.',
    });
  }

  return ok({ supabaseUrl, supabasePublishableKey });
}
