import { mapUnknownError } from '../lib/errors';
import { err, ok, type Result } from '../lib/result';
import { getSupabaseClient } from '../lib/supabase';
import {
  decodeArray,
  decodeDeactivateResult,
  decodeDepartment,
  decodeOperationalRole,
  decodeProfile,
  decodeTeamMember,
} from '../lib/validation';
import type {
  AppError,
  AppRole,
  DeactivateResult,
  Department,
  OperationalRole,
  Profile,
  TeamMember,
} from '../types/domain';

export async function listDepartments(
  signal?: AbortSignal,
): Promise<Result<readonly Department[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('departments')
      .select('id, name, created_at')
      .order('name', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'reparti', decodeDepartment);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function createDepartment(
  name: string,
  signal?: AbortSignal,
): Promise<Result<Department, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('departments')
      .insert({ name: name.trim() })
      .select('id, name, created_at');

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeDepartment(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function deleteDepartment(
  id: string,
  signal?: AbortSignal,
): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.from('departments').delete().eq('id', id);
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

export async function listOperationalRoles(
  signal?: AbortSignal,
): Promise<Result<readonly OperationalRole[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('operational_roles')
      .select('id, name, department_id, created_at')
      .order('name', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'ruoli operativi', decodeOperationalRole);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function createOperationalRole(
  name: string,
  departmentId: string | null,
  signal?: AbortSignal,
): Promise<Result<OperationalRole, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('operational_roles')
      .insert({ name: name.trim(), department_id: departmentId })
      .select('id, name, department_id, created_at');

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeOperationalRole(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function deleteOperationalRole(
  id: string,
  signal?: AbortSignal,
): Promise<Result<void, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.from('operational_roles').delete().eq('id', id);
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

export async function listTeamDirectory(
  signal?: AbortSignal,
): Promise<Result<readonly TeamMember[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('team_directory')
      .select('id, full_name, job_role, department_id, app_role, is_active')
      .order('full_name', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'directory team', decodeTeamMember);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function listAllProfilesForManager(
  signal?: AbortSignal,
): Promise<Result<readonly Profile[], AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('profiles')
      .select(
        'id, full_name, email, app_role, job_role, department_id, contract_weekly_hours, max_weekly_hours, min_rest_hours, is_active, created_at',
      )
      .order('full_name', { ascending: true });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeArray(data, 'profili team', decodeProfile);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export interface UpdateEmployeeInput {
  readonly fullName: string;
  readonly appRole: AppRole;
  readonly jobRole: string;
  readonly departmentId: string | null;
  readonly contractWeeklyHours: number;
  readonly maxWeeklyHours: number;
  readonly minRestHours: number;
  readonly isActive: boolean;
}

export async function updateProfileByManager(
  employeeId: string,
  input: UpdateEmployeeInput,
  signal?: AbortSignal,
): Promise<Result<Profile, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('profiles')
      .update({
        full_name: input.fullName.trim(),
        app_role: input.appRole,
        job_role: input.jobRole.trim(),
        department_id: input.departmentId,
        contract_weekly_hours: input.contractWeeklyHours,
        max_weekly_hours: input.maxWeeklyHours,
        min_rest_hours: input.minRestHours,
        is_active: input.isActive,
      })
      .eq('id', employeeId)
      .select(
        'id, full_name, email, app_role, job_role, department_id, contract_weekly_hours, max_weekly_hours, min_rest_hours, is_active, created_at',
      );

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query.single();
    if (error) return err(mapUnknownError(error));
    return decodeProfile(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}

export async function deactivateEmployee(
  employeeId: string,
  signal?: AbortSignal,
): Promise<Result<DeactivateResult, AppError>> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase.rpc('deactivate_employee', { p_employee_id: employeeId });
    if (signal) {
      query = query.abortSignal(signal);
    }
    const { data, error } = await query;
    if (error) return err(mapUnknownError(error));
    return decodeDeactivateResult(data);
  } catch (error: unknown) {
    return err(mapUnknownError(error));
  }
}
