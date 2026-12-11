import { mapUnknownError } from '../lib/errors';
import { err, type Result } from '../lib/result';
import { getSupabaseClient } from '../lib/supabase';
import { decodeArray, decodeSwapRequest } from '../lib/validation';
import type { AppError, ShiftSwapRequest } from '../types/domain';

const SELECT_COLUMNS =
  'id, shift_id, requester_id, target_employee_id, target_shift_id, note, status, colleague_responded_at, reviewed_by, reviewed_at, review_note, created_at';

export async function listShiftSwapRequests(
  signal?: AbortSignal,
): Promise<Result<readonly ShiftSwapRequest[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shift_swap_requests')
      .select(SELECT_COLUMNS)
      .order('created_at', { ascending: false });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'richieste cambio turno', decodeSwapRequest);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export interface CreateSwapInput {
  readonly shiftId: string;
  readonly requesterId: string;
  readonly targetEmployeeId: string | null;
  readonly targetShiftId: string | null;
  readonly note: string | null;
}

export async function createShiftSwapRequest(
  input: CreateSwapInput,
  signal?: AbortSignal,
): Promise<Result<ShiftSwapRequest, AppError>> {
  try {
    const isOpen = input.targetEmployeeId === null;
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shift_swap_requests')
      .insert({
        shift_id: input.shiftId,
        requester_id: input.requesterId,
        target_employee_id: input.targetEmployeeId,
        target_shift_id: isOpen ? null : input.targetShiftId,
        note: input.note,
        status: isOpen ? 'open' : 'pending_colleague',
      })
      .select(SELECT_COLUMNS);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeSwapRequest(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function cancelShiftSwapRequest(
  requestId: string,
  signal?: AbortSignal,
): Promise<Result<ShiftSwapRequest, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shift_swap_requests')
      .update({ status: 'cancelled' })
      .eq('id', requestId)
      .select(SELECT_COLUMNS);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeSwapRequest(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function respondToShiftSwap(
  requestId: string,
  accept: boolean,
  signal?: AbortSignal,
): Promise<Result<ShiftSwapRequest, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.rpc('respond_to_shift_swap', {
      p_request_id: requestId,
      p_accept: accept,
    });
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeSwapRequest(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function claimOpenShiftSwap(
  requestId: string,
  signal?: AbortSignal,
): Promise<Result<ShiftSwapRequest, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.rpc('claim_open_shift_swap', {
      p_request_id: requestId,
    });
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeSwapRequest(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function reviewShiftSwap(
  requestId: string,
  decision: 'approved' | 'rejected',
  reviewNote: string | null,
  signal?: AbortSignal,
): Promise<Result<ShiftSwapRequest, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.rpc('review_shift_swap', {
      p_request_id: requestId,
      p_decision: decision,
      p_review_note: reviewNote,
    });
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeSwapRequest(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}
