import { useCallback, useEffect, useRef, useState } from 'react';
import { readPublicEnv } from '../lib/env';
import { mapUnknownError } from '../lib/errors';
import { getSupabaseClient } from '../lib/supabase';
import { fetchOwnProfile } from '../services/auth';
import type { AppError, Profile } from '../types/domain';

export type AuthState =
  | { readonly status: 'config_error'; readonly error: AppError }
  | { readonly status: 'loading' }
  | { readonly status: 'unauthenticated' }
  | { readonly status: 'recovery' }
  | { readonly status: 'error'; readonly error: AppError }
  | { readonly status: 'authenticated'; readonly profile: Profile };

export function useAuth() {
  const envCheck = readPublicEnv();
  const [state, setState] = useState<AuthState>(() =>
    envCheck.ok
      ? { status: 'loading' }
      : { status: 'config_error', error: envCheck.error },
  );

  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);

  const loadProfileForUser = useCallback(async (userId: string) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    const profileRes = await fetchOwnProfile(userId, controller.signal);
    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    if (!profileRes.ok) {
      if (profileRes.error.code === 'ABORTED') {
        return;
      }
      setState({ status: 'error', error: profileRes.error });
      return;
    }

    setState({ status: 'authenticated', profile: profileRes.value });
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!envCheck.ok) {
      return;
    }
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.auth.getSession();
      if (!mountedRef.current) {
        return;
      }
      if (error) {
        setState({ status: 'error', error: mapUnknownError(error) });
        return;
      }
      const session = data.session;
      if (!session) {
        setState({ status: 'unauthenticated' });
        return;
      }
      await loadProfileForUser(session.user.id);
    } catch (error: unknown) {
      if (mountedRef.current) {
        setState({ status: 'error', error: mapUnknownError(error) });
      }
    }
  }, [envCheck.ok, loadProfileForUser]);

  useEffect(() => {
    mountedRef.current = true;
    if (!envCheck.ok) {
      return () => {
        mountedRef.current = false;
      };
    }

    const supabase = getSupabaseClient();
    void refreshProfile();

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mountedRef.current) {
        return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        setState({ status: 'recovery' });
        return;
      }
      if (!session) {
        setState({ status: 'unauthenticated' });
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void loadProfileForUser(session.user.id);
      }
    });

    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      authSub.subscription.unsubscribe();
    };
  }, [envCheck.ok, loadProfileForUser, refreshProfile]);

  return { state, refreshProfile };
}
