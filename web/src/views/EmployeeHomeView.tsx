import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Clock, Download } from 'lucide-react';
import {
  addDaysIso,
  computeEmployeeWeekHours,
  formatHours,
  formatIsoDateShort,
  formatIsoDayShort,
  formatRomeDateKey,
  formatRomeTime,
  getIsoWeekMonday,
  shiftDurationHours,
} from '../lib/dates';
import { buildShiftsIcs, downloadIcsFile } from '../lib/icsExport';
import { listShiftsForWeek } from '../services/shifts';
import { createShiftSwapRequest, listShiftSwapRequests } from '../services/swaps';
import { listTeamDirectory } from '../services/team';
import { listUnavailabilities } from '../services/unavailabilities';
import type {
  Profile,
  Shift,
  ShiftSwapRequest,
  TeamMember,
  Unavailability,
} from '../types/domain';
import { SwapProposalModal } from '../components/SwapProposalModal';
import { AlertBanner, Badge, EmptyState, LoadingSkeleton } from '../components/ui';

export function EmployeeHomeView({
  profile,
  refreshToken,
  onMutated,
}: {
  profile: Profile;
  refreshToken: number;
  onMutated: () => void;
}) {
  const todayIso = formatRomeDateKey(new Date());
  const currentMonday = getIsoWeekMonday(todayIso);
  const [weekMonday, setWeekMonday] = useState(currentMonday);

  const [weekShifts, setWeekShifts] = useState<readonly Shift[]>([]);
  const [upcomingPool, setUpcomingPool] = useState<readonly Shift[]>([]);
  const [loadedWeekMondays, setLoadedWeekMondays] = useState<readonly string[]>([]);
  const [colleagues, setColleagues] = useState<readonly TeamMember[]>([]);
  const [unavailabilities, setUnavailabilities] = useState<readonly Unavailability[]>([]);
  const [swaps, setSwaps] = useState<readonly ShiftSwapRequest[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const [swapTargetShift, setSwapTargetShift] = useState<Shift | null>(null);
  const [swapBusy, setSwapBusy] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);

    const nextMonday = addDaysIso(currentMonday, 7);
    const distinctWeeks = Array.from(new Set([weekMonday, currentMonday, nextMonday]));

    const [weekResults, teamRes, unavailRes, swapRes] = await Promise.all([
      Promise.all(distinctWeeks.map((monday) => listShiftsForWeek(monday, controller.signal))),
      listTeamDirectory(controller.signal),
      listUnavailabilities(controller.signal),
      listShiftSwapRequests(controller.signal),
    ]);

    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    const firstFailure = [...weekResults, teamRes, unavailRes, swapRes].find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      if (firstFailure.error.code !== 'ABORTED') {
        setErrorMsg(firstFailure.error.message);
      }
      setLoading(false);
      return;
    }

    const shiftsByWeek = new Map<string, readonly Shift[]>();
    distinctWeeks.forEach((monday, idx) => {
      const res = weekResults[idx];
      if (res && res.ok) {
        shiftsByWeek.set(monday, res.value);
      }
    });

    setWeekShifts(shiftsByWeek.get(weekMonday) ?? []);
    const mergedUpcoming = new Map<string, Shift>();
    for (const s of [
      ...(shiftsByWeek.get(currentMonday) ?? []),
      ...(shiftsByWeek.get(nextMonday) ?? []),
    ]) {
      mergedUpcoming.set(s.id, s);
    }
    setUpcomingPool([...mergedUpcoming.values()]);
    setLoadedWeekMondays(distinctWeeks);

    if (teamRes.ok) setColleagues(teamRes.value);
    if (unavailRes.ok) setUnavailabilities(unavailRes.value);
    if (swapRes.ok) setSwaps(swapRes.value);

    setLoading(false);
  }, [currentMonday, weekMonday]);

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, [loadData, refreshToken]);

  const mergedTeamShifts = useMemo(() => {
    const map = new Map<string, Shift>();
    for (const s of upcomingPool) {
      map.set(s.id, s);
    }
    for (const s of weekShifts) {
      map.set(s.id, s);
    }
    return [...map.values()];
  }, [upcomingPool, weekShifts]);

  const approvedUnavailabilities = useMemo(
    () => unavailabilities.filter((u) => u.status === 'approved'),
    [unavailabilities],
  );

  const weekEnd = addDaysIso(weekMonday, 7);
  const myWeekShifts = weekShifts.filter((s) => {
    if (s.employeeId !== profile.id) return false;
    const key = formatRomeDateKey(s.startsAt);
    return key >= weekMonday && key < weekEnd;
  });

  const nowMs = Date.now();
  const nextShift = upcomingPool
    .filter((s) => s.employeeId === profile.id && Date.parse(s.endsAt) > nowMs)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];

  const mySelectedWeekHours = computeEmployeeWeekHours(weekShifts, profile.id, weekMonday);

  const activeSwapShiftIds = new Set(
    swaps
      .filter((sw) => sw.status === 'open' || sw.status === 'pending_colleague' || sw.status === 'pending_manager')
      .map((sw) => sw.shiftId),
  );

  const recentOutcomes = [
    ...unavailabilities
      .filter((u) => u.status !== 'pending')
      .map((u) => ({
        id: `u-${u.id}`,
        title: `${u.kind} (${formatIsoDateShort(u.startDate)})`,
        status: u.status,
        note: u.reviewNote,
        ts: Date.parse(u.reviewedAt ?? u.createdAt),
      })),
    ...swaps
      .filter(
        (sw) =>
          sw.requesterId === profile.id &&
          (sw.status === 'approved' || sw.status === 'rejected' || sw.status === 'declined_by_colleague'),
      )
      .map((sw) => ({
        id: `s-${sw.id}`,
        title: sw.targetShiftId ? 'Scambio turno 1:1' : 'Cessione turno',
        status: sw.status,
        note: sw.reviewNote,
        ts: Date.parse(sw.reviewedAt ?? sw.colleagueRespondedAt ?? sw.createdAt),
      })),
  ]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 4);

  const handleSubmitSwap = async (payload: {
    shiftId: string;
    targetEmployeeId: string | null;
    targetShiftId: string | null;
    note: string | null;
  }) => {
    setSwapBusy(true);
    setSwapError(null);
    const res = await createShiftSwapRequest({
      ...payload,
      requesterId: profile.id,
    });
    setSwapBusy(false);

    if (!res.ok) {
      setSwapError(res.error.message);
      return;
    }

    setSwapTargetShift(null);
    setFeedback({
      tone: 'ok',
      text:
        payload.targetEmployeeId === null
          ? 'Turno pubblicato nella bacheca aperta del team.'
          : 'Proposta inviata al collega selezionato.',
    });
    void loadData();
    onMutated();
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">I miei turni</h1>
          <p className="page-subtitle">
            {profile.fullName} · {profile.jobRole}
          </p>
        </div>
      </div>

      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
      {errorMsg ? <AlertBanner tone="danger" message={errorMsg} /> : null}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Prossimo turno</span>
              {nextShift ? (
                <>
                  <div className="kpi-value mono" style={{ fontSize: 18 }}>
                    {formatIsoDayShort(formatRomeDateKey(nextShift.startsAt))}{' '}
                    {formatIsoDateShort(formatRomeDateKey(nextShift.startsAt))}
                  </div>
                  <div className="mono" style={{ fontSize: 14, color: 'var(--accent)' }}>
                    {formatRomeTime(nextShift.startsAt)}–{formatRomeTime(nextShift.endsAt)}
                  </div>
                  <div className="kpi-meta">{nextShift.roleLabel ?? 'Turno generico'}</div>
                </>
              ) : (
                <>
                  <div className="kpi-value" style={{ fontSize: 16 }}>
                    Nessuno in programma
                  </div>
                  <div className="kpi-meta">Nelle prossime due settimane</div>
                </>
              )}
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Ore settimana selezionata</span>
              <div className="kpi-value mono">
                {formatHours(mySelectedWeekHours)} / {formatHours(profile.contractWeeklyHours)}
              </div>
              <div className="kpi-meta">
                Limite contrattuale max {formatHours(profile.maxWeeklyHours)} · Riposo min{' '}
                {profile.minRestHours}h
              </div>
            </div>
          </div>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="section-title">Agenda personale</h2>
                <div className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {formatIsoDateShort(weekMonday)} – {formatIsoDateShort(addDaysIso(weekMonday, 6))}
                </div>
              </div>

              <div className="toolbar-group">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setWeekMonday((w) => addDaysIso(w, -7))}
                  aria-label="Settimana precedente"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setWeekMonday(currentMonday)}
                >
                  Oggi
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setWeekMonday((w) => addDaysIso(w, 7))}
                  aria-label="Settimana successiva"
                >
                  <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={myWeekShifts.length === 0}
                  onClick={() => {
                    const ics = buildShiftsIcs({
                      shifts: myWeekShifts,
                      calendarName: `Turni ${profile.fullName} (${weekMonday})`,
                    });
                    downloadIcsFile(ics, `turni-${weekMonday}.ics`);
                  }}
                  title="Esporta i tuoi turni della settimana in formato calendario .ics"
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Esporta .ics</span>
                </button>
              </div>
            </div>

            <div className="panel-body">
              {myWeekShifts.length === 0 ? (
                <EmptyState
                  title="Nessun turno assegnato"
                  description="Non risultano turni assegnati a tuo nome in questa settimana."
                />
              ) : (
                <div className="list-stack">
                  {myWeekShifts.map((s) => {
                    const dayKey = formatRomeDateKey(s.startsAt);
                    const isFuture = Date.parse(s.startsAt) > nowMs;
                    const hasActiveSwap = activeSwapShiftIds.has(s.id);
                    const hours = shiftDurationHours(s);

                    return (
                      <div key={s.id} className="item-card">
                        <div className="item-card-row">
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong>
                                {formatIsoDayShort(dayKey)} {formatIsoDateShort(dayKey)}
                              </strong>
                              <Badge tone="neutral">{s.roleLabel ?? 'Generico'}</Badge>
                              {hasActiveSwap ? <Badge tone="warn">Cambio in corso</Badge> : null}
                            </div>
                            <div
                              className="mono"
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                marginTop: 4,
                                color: 'var(--text-primary)',
                              }}
                            >
                              <Clock size={13} aria-hidden="true" />
                              <span>
                                {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)} (
                                {formatHours(hours)})
                              </span>
                            </div>
                            {s.notes ? (
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                                {s.notes}
                              </div>
                            ) : null}
                          </div>

                          {isFuture && !hasActiveSwap ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setSwapError(null);
                                setSwapTargetShift(s);
                              }}
                            >
                              <ArrowLeftRight size={13} aria-hidden="true" />
                              <span>Cedi / Scambia</span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {recentOutcomes.length > 0 ? (
            <section className="panel">
              <div className="panel-header">
                <h2 className="section-title">Aggiornamenti recenti sulle tue richieste</h2>
              </div>
              <div className="panel-body">
                <div className="list-stack">
                  {recentOutcomes.map((item) => (
                    <div key={item.id} className="item-card">
                      <div className="item-card-row">
                        <div>
                          <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>
                            {item.title}
                          </div>
                          {item.note ? (
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                              Motivazione: {item.note}
                            </div>
                          ) : null}
                        </div>
                        <Badge tone={item.status === 'approved' ? 'ok' : 'danger'}>
                          {item.status === 'approved'
                            ? 'Approvata'
                            : item.status === 'declined_by_colleague'
                              ? 'Rifiutata dal collega'
                              : 'Rifiutata'}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ) : null}
        </>
      )}

      <SwapProposalModal
        isOpen={swapTargetShift !== null}
        shift={swapTargetShift}
        currentUserProfile={profile}
        colleagues={colleagues}
        teamShifts={mergedTeamShifts}
        loadedWeekMondays={loadedWeekMondays}
        approvedUnavailabilities={approvedUnavailabilities}
        busy={swapBusy}
        errorMessage={swapError}
        onClose={() => setSwapTargetShift(null)}
        onSubmit={(payload) => void handleSubmitSwap(payload)}
      />
    </>
  );
}
