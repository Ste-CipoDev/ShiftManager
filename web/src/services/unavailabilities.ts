import { mapUnknownError } from '../lib/errors';
import { err, ok, type Result } from '../lib/result';
import { getSupabaseClient } from '../lib/supabase';
import { decodeArray, decodeUnavailability } from '../lib/validation';
import type { AppError, Unavailability, UnavailabilityKind } from '../types/domain';

const SELECT_COLUMNS =
  'id, employee_id, start_date, end_date, start_time, end_time, kind, reason, status, reviewed_by, reviewed_at, review_note, created_at';

export async function listUnavailabilities(
  signal?: AbortSignal,
): Promise<Result<readonly Unavailability[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('unavailabilities')
      .select(SELECT_COLUMNS)
      .order('start_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'assenze e permessi', decodeUnavailability);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function listApprovedUnavailabilitiesForWeek(
  weekMondayIso: string,
  weekSundayIso: string,
  signal?: AbortSignal,
): Promise<Result<readonly Unavailability[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('unavailabilities')
      .select(SELECT_COLUMNS)
      .eq('status', 'approved')
      .lte('start_date', weekSundayIso)
      .gte('end_date', weekMondayIso);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'assenze approvate', decodeUnavailability);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export interface UnavailabilityInput {
  readonly employeeId: string;
  readonly kind: UnavailabilityKind;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly reason: string | null;
}

export async function createUnavailability(
  input: UnavailabilityInput,
  signal?: AbortSignal,
): Promise<Result<Unavailability, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('unavailabilities')
      .insert({
        employee_id: input.employeeId,
        kind: input.kind,
        start_date: input.startDate,
        end_date: input.endDate,
        start_time: input.startTime,
        end_time: input.endTime,
        reason: input.reason,
        status: 'pending',
      })
      .select(SELECT_COLUMNS);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeUnavailability(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function updatePendingUnavailability(
  id: string,
  input: Omit<UnavailabilityInput, 'employeeId'>,
  signal?: AbortSignal,
): Promise<Result<Unavailability, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('unavailabilities')
      .update({
        kind: input.kind,
        start_date: input.startDate,
        end_date: input.endDate,
        start_time: input.startTime,
        end_time: input.endTime,
        reason: input.reason,
      })
      .eq('id', id)
      .select(SELECT_COLUMNS);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeUnavailability(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function deletePendingUnavailability(
  id: string,
  signal?: AbortSignal,
): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.from('unavailabilities').delete().eq('id', id);
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { error } = await query;
    if (error) return err(mapUnknownError(error));
    return ok(undefined);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function reviewUnavailability(
  requestId: string,
  decision: 'approved' | 'rejected',
  reviewNote: string | null,
  signal?: AbortSignal,
): Promise<Result<Unavailability, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.rpc('review_unavailability', {
      p_request_id: requestId,
      p_decision: decision,
      p_review_note: reviewNote,
    });
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeUnavailability(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}
