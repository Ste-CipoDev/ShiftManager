import { mapUnknownError } from '../lib/errors';
import { err, ok, type Result } from '../lib/result';
import { getSupabaseClient } from '../lib/supabase';
import { decodeProfile } from '../lib/validation';
import type { AppError, Profile } from '../types/domain';

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      return err(mapUnknownError(error));
    }
    return ok(undefined);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function signUpWithPassword(
  fullName: string,
  email: string,
  password: string,
): Promise<Result<{ needsEmailConfirmation: boolean }, AppError>> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
        },
      },
    });
    if (error) {
      return err(mapUnknownError(error));
    }
    return ok({ needsEmailConfirmation: data.session === null });
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function sendPasswordReset(email: string): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    const redirectTo = `${window.location.origin}/`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) {
      return err(mapUnknownError(error));
    }
    return ok(undefined);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function updatePassword(newPassword: string): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return err(mapUnknownError(error));
    }
    return ok(undefined);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function signOut(): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return err(mapUnknownError(error));
    }
    return ok(undefined);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function fetchOwnProfile(
  userId: string,
  signal?: AbortSignal,
): Promise<Result<Profile, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('profiles')
      .select(
        'id, full_name, email, app_role, job_role, department_id, contract_weekly_hours, max_weekly_hours, min_rest_hours, is_active, created_at',
      )
      .eq('id', userId);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) {
      return err(mapUnknownError(error));
    }
    return decodeProfile(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function updateOwnFullName(
  userId: string,
  fullName: string,
  signal?: AbortSignal,
): Promise<Result<Profile, AppError>> {
  const trimmed = fullName.trim();
  if (trimmed.length < 2) {
    return err({
      code: 'VALIDATION',
      message: 'Inserisci nome e cognome (almeno 2 caratteri).',
    });
  }

  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('profiles')
      .update({ full_name: trimmed })
      .eq('id', userId)
      .select(
        'id, full_name, email, app_role, job_role, department_id, contract_weekly_hours, max_weekly_hours, min_rest_hours, is_active, created_at',
      );

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) {
      return err(mapUnknownError(error));
    }
    return decodeProfile(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}
