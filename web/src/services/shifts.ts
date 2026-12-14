import { addDaysIso, toRomeIsoTimestamp } from '../lib/dates';
import { mapUnknownError } from '../lib/errors';
import { err, ok, type Result } from '../lib/result';
import { getSupabaseClient } from '../lib/supabase';
import { decodeArray, decodeCopyWeekResult, decodeShift } from '../lib/validation';
import type { AppError, CopyWeekResult, Shift } from '../types/domain';

export async function listShiftsForWeek(
  weekMondayIso: string,
  signal?: AbortSignal,
): Promise<Result<readonly Shift[], AppError>> {
  try {
    // Include eventuale margine precedente/successivo per turni notturni a cavallo di mezzanotte
    const rangeStart = toRomeIsoTimestamp(addDaysIso(weekMondayIso, -1), '00:00');
    const rangeEnd = toRomeIsoTimestamp(addDaysIso(weekMondayIso, 8), '00:00');

    const supabase = getSupabaseClient();
    let query = supabase
      .from('shifts')
      .select('id, employee_id, starts_at, ends_at, role_label, notes, created_by')
      .gte('starts_at', rangeStart)
      .lt('starts_at', rangeEnd)
      .order('starts_at', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'turni', decodeShift);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function listShiftsByIds(
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<Result<readonly Shift[], AppError>> {
  if (ids.length === 0) {
    return ok([]);
  }
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shifts')
      .select('id, employee_id, starts_at, ends_at, role_label, notes, created_by')
      .in('id', [...ids]);

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'turni collegati', decodeShift);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function listEmployeeShiftsInRange(
  employeeId: string,
  rangeStartIso: string,
  rangeEndIso: string,
  signal?: AbortSignal,
): Promise<Result<readonly Shift[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shifts')
      .select('id, employee_id, starts_at, ends_at, role_label, notes, created_by')
      .eq('employee_id', employeeId)
      .gte('starts_at', rangeStartIso)
      .lt('starts_at', rangeEndIso)
      .order('starts_at', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'turni dipendente', decodeShift);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function listShiftsForEmployeesInRange(
  employeeIds: readonly string[],
  rangeStartIso: string,
  rangeEndIso: string,
  signal?: AbortSignal,
): Promise<Result<readonly Shift[], AppError>> {
  if (employeeIds.length === 0) {
    return ok([]);
  }
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shifts')
      .select('id, employee_id, starts_at, ends_at, role_label, notes, created_by')
      .in('employee_id', [...employeeIds])
      .gte('starts_at', rangeStartIso)
      .lt('starts_at', rangeEndIso)
      .order('starts_at', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'turni dipendenti', decodeShift);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export interface UpsertShiftInput {
  readonly employeeId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly roleLabel: string | null;
  readonly notes: string | null;
  readonly createdBy: string;
}

export async function createShift(
  input: UpsertShiftInput,
  signal?: AbortSignal,
): Promise<Result<Shift, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shifts')
      .insert({
        employee_id: input.employeeId,
        starts_at: input.startsAt,
        ends_at: input.endsAt,
        role_label: input.roleLabel,
        notes: input.notes,
        created_by: input.createdBy,
      })
      .select('id, employee_id, starts_at, ends_at, role_label, notes, created_by');

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeShift(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function updateShift(
  shiftId: string,
  input: Omit<UpsertShiftInput, 'createdBy'>,
  signal?: AbortSignal,
): Promise<Result<Shift, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('shifts')
      .update({
        employee_id: input.employeeId,
        starts_at: input.startsAt,
        ends_at: input.endsAt,
        role_label: input.roleLabel,
        notes: input.notes,
      })
      .eq('id', shiftId)
      .select('id, employee_id, starts_at, ends_at, role_label, notes, created_by');

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeShift(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function deleteShift(
  shiftId: string,
  signal?: AbortSignal,
): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.from('shifts').delete().eq('id', shiftId);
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

export async function copyPreviousWeekShifts(
  targetWeekMondayIso: string,
  departmentId: string | null,
  signal?: AbortSignal,
): Promise<Result<CopyWeekResult, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.rpc('copy_previous_week_shifts', {
      p_target_week_monday: targetWeekMondayIso,
      p_department_id: departmentId,
    });
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeCopyWeekResult(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}
