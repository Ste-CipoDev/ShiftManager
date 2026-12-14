import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  addDaysIso,
  diffDaysIso,
  formatIsoDateShort,
  formatRomeDateKey,
  formatRomeTime,
  getIsoWeekMonday,
  isDatePeriodCovered,
  isValidDateIso,
  toRomeIsoTimestamp,
  type DateIsoRange,
} from '../lib/dates';
import { evaluateIncomingSwapForEmployee } from '../lib/swapChecks';
import { MAX_UNAVAILABILITY_SPAN_DAYS } from '../lib/validation';
import { listEmployeeShiftsInRange, listShiftsByIds } from '../services/shifts';
import {
  cancelShiftSwapRequest,
  claimOpenShiftSwap,
  listShiftSwapRequests,
  respondToShiftSwap,
} from '../services/swaps';
import { listTeamDirectory } from '../services/team';
import {
  createUnavailability,
  deletePendingUnavailability,
  listUnavailabilities,
  updatePendingUnavailability,
} from '../services/unavailabilities';
import type {
  Profile,
  Shift,
  ShiftSwapRequest,
  TeamMember,
  Unavailability,
} from '../types/domain';
import { IncomingSwapPreviewBox } from '../components/SwapPreviewCard';
import {
  UnavailabilityModal,
  type UnavailabilityFormPayload,
} from '../components/UnavailabilityModal';
import { AlertBanner, Badge, EmptyState, LoadingSkeleton } from '../components/ui';

type RequestsTab = 'absences' | 'swaps' | 'board';

function buildContiguousWeekMondays(minMonday: string, maxMonday: string): readonly string[] {
  const weeks: string[] = [];
  let cursor = minMonday;
  while (cursor <= maxMonday) {
    weeks.push(cursor);
    cursor = addDaysIso(cursor, 7);
  }
  return weeks;
}

function mergeUniqueShifts(base: readonly Shift[], incoming: readonly Shift[]): readonly Shift[] {
  if (incoming.length === 0) {
    return base;
  }
  const byId = new Map<string, Shift>();
  for (const shift of base) {
    byId.set(shift.id, shift);
  }
  for (const shift of incoming) {
    byId.set(shift.id, shift);
  }
  return [...byId.values()];
}

export function EmployeeRequestsView({
  profile,
  refreshToken,
  onMutated,
}: {
  profile: Profile;
  refreshToken: number;
  onMutated: () => void;
}) {
  const [tab, setTab] = useState<RequestsTab>('absences');
  const [unavailabilities, setUnavailabilities] = useState<readonly Unavailability[]>([]);
  const [swaps, setSwaps] = useState<readonly ShiftSwapRequest[]>([]);
  const [members, setMembers] = useState<readonly TeamMember[]>([]);
  const [shiftsById, setShiftsById] = useState<ReadonlyMap<string, Shift>>(new Map());
  const [employeeShifts, setEmployeeShifts] = useState<readonly Shift[]>([]);
  const [loadedWeekMondays, setLoadedWeekMondays] = useState<readonly string[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const [unavailModalOpen, setUnavailModalOpen] = useState(false);
  const [editingUnavail, setEditingUnavail] = useState<Unavailability | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalShifts, setModalShifts] = useState<readonly Shift[]>([]);
  const [modalLoadedRanges, setModalLoadedRanges] = useState<readonly DateIsoRange[]>([]);
  const [modalShiftsLoading, setModalShiftsLoading] = useState(false);
  const [modalShiftsFetchError, setModalShiftsFetchError] = useState(false);
  const [modalPeriod, setModalPeriod] = useState<DateIsoRange | null>(null);

  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);

    const [unavailRes, swapRes, dirRes] = await Promise.all([
      listUnavailabilities(controller.signal),
      listShiftSwapRequests(controller.signal),
      listTeamDirectory(controller.signal),
    ]);

    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    const firstFailure = [unavailRes, swapRes, dirRes].find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      if (firstFailure.error.code !== 'ABORTED') {
        setErrorMsg(firstFailure.error.message);
      }
      setLoading(false);
      return;
    }

    if (unavailRes.ok) setUnavailabilities(unavailRes.value);
    if (dirRes.ok) setMembers(dirRes.value);
    if (swapRes.ok) {
      setSwaps(swapRes.value);
      const ids = new Set<string>();
      for (const sw of swapRes.value) {
        ids.add(sw.shiftId);
        if (sw.targetShiftId) ids.add(sw.targetShiftId);
      }
      const shiftsRes = await listShiftsByIds([...ids], controller.signal);
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }
      if (!shiftsRes.ok) {
        if (shiftsRes.error.code !== 'ABORTED') {
          setErrorMsg(shiftsRes.error.message);
        }
        setLoading(false);
        return;
      }

      const loadedShiftsMap = new Map(shiftsRes.value.map((s) => [s.id, s]));
      setShiftsById(loadedShiftsMap);

      const currentMonday = getIsoWeekMonday(formatRomeDateKey(new Date()));
      const horizonEndIso = addDaysIso(currentMonday, 56);
      const nowMs = Date.now();
      const weeksInScope = new Set<string>();

      for (const sw of swapRes.value) {
        const isRelevant =
          (sw.status === 'open' && sw.requesterId !== profile.id) ||
          (sw.targetEmployeeId === profile.id && sw.status === 'pending_colleague');
        if (!isRelevant) {
          continue;
        }
        const incomingShift = loadedShiftsMap.get(sw.shiftId);
        if (!incomingShift) {
          continue;
        }
        const incomingStartMs = Date.parse(incomingShift.startsAt);
        const incomingDateKey = formatRomeDateKey(incomingShift.startsAt);
        if (
          !Number.isFinite(incomingStartMs) ||
          incomingStartMs <= nowMs ||
          incomingDateKey > horizonEndIso
        ) {
          continue;
        }
        weeksInScope.add(getIsoWeekMonday(incomingDateKey));

        if (sw.targetShiftId) {
          const outgoingShift = loadedShiftsMap.get(sw.targetShiftId);
          if (outgoingShift) {
            const outgoingStartMs = Date.parse(outgoingShift.startsAt);
            const outgoingDateKey = formatRomeDateKey(outgoingShift.startsAt);
            if (
              Number.isFinite(outgoingStartMs) &&
              outgoingStartMs > nowMs &&
              outgoingDateKey <= horizonEndIso
            ) {
              weeksInScope.add(getIsoWeekMonday(outgoingDateKey));
            }
          }
        }
      }

      if (weeksInScope.size > 0) {
        const sortedWeeks = [...weeksInScope].sort();
        const minMonday = sortedWeeks[0];
        const maxMonday = sortedWeeks[sortedWeeks.length - 1];
        if (minMonday && maxMonday) {
          const empShiftsRes = await listEmployeeShiftsInRange(
            profile.id,
            toRomeIsoTimestamp(addDaysIso(minMonday, -1), '00:00'),
            toRomeIsoTimestamp(addDaysIso(maxMonday, 8), '00:00'),
            controller.signal,
          );
          if (!mountedRef.current || controller.signal.aborted) {
            return;
          }
          if (empShiftsRes.ok) {
            setEmployeeShifts(empShiftsRes.value);
            setLoadedWeekMondays(buildContiguousWeekMondays(minMonday, maxMonday));
          } else if (empShiftsRes.error.code !== 'ABORTED') {
            setEmployeeShifts([]);
            setLoadedWeekMondays([]);
          }
        }
      } else {
        setEmployeeShifts([]);
        setLoadedWeekMondays([]);
      }
    }
    setModalShifts([]);
    setModalLoadedRanges([]);
    setModalShiftsFetchError(false);
    setLoading(false);
  }, [profile.id]);

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, [loadData, refreshToken]);

  const baseLoadedRanges = useMemo<readonly DateIsoRange[]>(() => {
    if (loadedWeekMondays.length === 0) {
      return [];
    }
    const minMonday = loadedWeekMondays[0];
    const maxMonday = loadedWeekMondays[loadedWeekMondays.length - 1];
    if (!minMonday || !maxMonday) {
      return [];
    }
    return [{ startDate: addDaysIso(minMonday, -1), endDate: addDaysIso(maxMonday, 7) }];
  }, [loadedWeekMondays]);

  const combinedModalShifts = useMemo(
    () => mergeUniqueShifts(employeeShifts, modalShifts),
    [employeeShifts, modalShifts],
  );

  const combinedModalLoadedRanges = useMemo<readonly DateIsoRange[]>(
    () => [...baseLoadedRanges, ...modalLoadedRanges],
    [baseLoadedRanges, modalLoadedRanges],
  );

  const handleModalPeriodChange = useCallback((startDate: string, endDate: string) => {
    setModalPeriod((prev) =>
      prev && prev.startDate === startDate && prev.endDate === endDate
        ? prev
        : { startDate, endDate },
    );
  }, []);

  useEffect(() => {
    if (!unavailModalOpen || !modalPeriod) {
      setModalShiftsLoading(false);
      setModalShiftsFetchError(false);
      return;
    }

    const { startDate, endDate } = modalPeriod;
    if (
      !isValidDateIso(startDate) ||
      !isValidDateIso(endDate) ||
      endDate < startDate ||
      diffDaysIso(startDate, endDate) > MAX_UNAVAILABILITY_SPAN_DAYS ||
      isDatePeriodCovered(startDate, endDate, combinedModalLoadedRanges)
    ) {
      setModalShiftsLoading(false);
      setModalShiftsFetchError(false);
      return;
    }

    const controller = new AbortController();
    setModalShiftsLoading(true);
    setModalShiftsFetchError(false);

    const timerId = window.setTimeout(() => {
      void (async () => {
        const res = await listEmployeeShiftsInRange(
          profile.id,
          toRomeIsoTimestamp(addDaysIso(startDate, -1), '00:00'),
          toRomeIsoTimestamp(addDaysIso(endDate, 1), '00:00'),
          controller.signal,
        );

        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }

        setModalShiftsLoading(false);
        if (res.ok) {
          setModalShifts((prev) => mergeUniqueShifts(prev, res.value));
          setModalLoadedRanges((prev) => [
            ...prev,
            { startDate: addDaysIso(startDate, -1), endDate },
          ]);
          setModalShiftsFetchError(false);
        } else if (res.error.code !== 'ABORTED') {
          setModalShiftsFetchError(true);
        }
      })();
    }, 250);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [unavailModalOpen, modalPeriod, profile.id, combinedModalLoadedRanges]);

  const nameOf = (id: string | null) =>
    (id ? members.find((m) => m.id === id)?.fullName : null) ?? 'Team';

  const formatShiftRef = (shiftId: string | null) => {
    if (!shiftId) return null;
    const s = shiftsById.get(shiftId);
    if (!s) return 'Turno non disponibile';
    return `${formatIsoDateShort(formatRomeDateKey(s.startsAt))} · ${formatRomeTime(s.startsAt)}–${formatRomeTime(s.endsAt)} (${s.roleLabel ?? 'Generico'})`;
  };

  const handleSaveUnavailability = async (payload: UnavailabilityFormPayload) => {
    setModalBusy(true);
    setModalError(null);

    const res = editingUnavail
      ? await updatePendingUnavailability(editingUnavail.id, payload)
      : await createUnavailability({ ...payload, employeeId: profile.id });

    setModalBusy(false);

    if (!res.ok) {
      setModalError(res.error.message);
      return;
    }

    setUnavailModalOpen(false);
    setFeedback({
      tone: 'ok',
      text: editingUnavail ? 'Richiesta aggiornata.' : 'Richiesta inviata al Manager.',
    });
    void loadData();
    onMutated();
  };

  const handleDeleteUnavailability = async (id: string) => {
    setActionBusyId(id);
    const res = await deletePendingUnavailability(id);
    setActionBusyId(null);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    setFeedback({ tone: 'ok', text: 'Richiesta annullata.' });
    void loadData();
    onMutated();
  };

  const handleRespondSwap = async (id: string, accept: boolean) => {
    setActionBusyId(id);
    const res = await respondToShiftSwap(id, accept);
    setActionBusyId(null);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    setFeedback({
      tone: 'ok',
      text: accept
        ? 'Proposta accettata: ora è in attesa di approvazione del Manager.'
        : 'Proposta rifiutata.',
    });
    void loadData();
    onMutated();
  };

  const handleClaimOpenSwap = async (id: string) => {
    setActionBusyId(id);
    const res = await claimOpenShiftSwap(id);
    setActionBusyId(null);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    setFeedback({
      tone: 'ok',
      text: 'Candidatura registrata: richiesta inviata al Manager per approvazione.',
    });
    void loadData();
    onMutated();
  };

  const handleCancelSwap = async (id: string) => {
    setActionBusyId(id);
    const res = await cancelShiftSwapRequest(id);
    setActionBusyId(null);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    setFeedback({ tone: 'ok', text: 'Proposta di cambio turno ritirata.' });
    void loadData();
    onMutated();
  };

  const approvedUnavailabilities = useMemo(
    () => unavailabilities.filter((u) => u.status === 'approved'),
    [unavailabilities],
  );

  const incomingProposals = swaps.filter(
    (sw) => sw.targetEmployeeId === profile.id && sw.status === 'pending_colleague',
  );
  const myProposals = swaps.filter((sw) => sw.requesterId === profile.id);
  const openBoard = swaps.filter(
    (sw) => sw.status === 'open' && sw.requesterId !== profile.id,
  );

  const renderSwapStatus = (status: ShiftSwapRequest['status']) => {
    switch (status) {
      case 'open':
        return <Badge tone="accent">In bacheca</Badge>;
      case 'pending_colleague':
        return <Badge tone="warn">Attesa collega</Badge>;
      case 'pending_manager':
        return <Badge tone="warn">Attesa Manager</Badge>;
      case 'approved':
        return <Badge tone="ok">Approvato</Badge>;
      case 'declined_by_colleague':
        return <Badge tone="danger">Rifiutato dal collega</Badge>;
      case 'rejected':
        return <Badge tone="danger">Rifiutato</Badge>;
      case 'cancelled':
        return <Badge tone="neutral">Annullato</Badge>;
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Richieste e bacheca</h1>
          <p className="page-subtitle">
            Ferie, permessi orari, proposte di cambio turno e turni disponibili dal team.
          </p>
        </div>

        {tab === 'absences' ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingUnavail(null);
              setModalError(null);
              setUnavailModalOpen(true);
            }}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Nuova assenza / permesso</span>
          </button>
        ) : null}
      </div>

      <div className="segmented" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`segmented-btn ${tab === 'absences' ? 'active' : ''}`}
          onClick={() => setTab('absences')}
        >
          Le mie assenze
        </button>
        <button
          type="button"
          className={`segmented-btn ${tab === 'swaps' ? 'active' : ''}`}
          onClick={() => setTab('swaps')}
        >
          <span>Cambi turno</span>
          {incomingProposals.length > 0 ? <Badge tone="warn">{incomingProposals.length}</Badge> : null}
        </button>
        <button
          type="button"
          className={`segmented-btn ${tab === 'board' ? 'active' : ''}`}
          onClick={() => setTab('board')}
        >
          <span>Bacheca team</span>
          {openBoard.length > 0 ? <Badge tone="accent">{openBoard.length}</Badge> : null}
        </button>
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
      ) : tab === 'absences' ? (
        unavailabilities.length === 0 ? (
          <div className="panel">
            <EmptyState
              title="Nessuna richiesta inserita"
              description="Invia una richiesta di ferie, permesso (anche orario) o indisponibilità."
            />
          </div>
        ) : (
          <div className="list-stack">
            {unavailabilities.map((u) => (
              <div key={u.id} className="item-card">
                <div className="item-card-row">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ textTransform: 'capitalize' }}>{u.kind}</strong>
                      <Badge
                        tone={
                          u.status === 'approved'
                            ? 'ok'
                            : u.status === 'rejected'
                              ? 'danger'
                              : 'warn'
                        }
                      >
                        {u.status === 'approved'
                          ? 'Approvata'
                          : u.status === 'rejected'
                            ? 'Rifiutata'
                            : 'In attesa'}
                      </Badge>
                    </div>
                    <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                      {formatIsoDateShort(u.startDate)}
                      {u.endDate !== u.startDate ? ` – ${formatIsoDateShort(u.endDate)}` : ''}
                      {u.startTime && u.endTime ? ` · ${u.startTime}–${u.endTime}` : ' · Giornata intera'}
                    </div>
                    {u.reason ? (
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {u.reason}
                      </div>
                    ) : null}
                    {u.reviewNote ? (
                      <div style={{ fontSize: 12, color: 'var(--text-primary)', marginTop: 4 }}>
                        Esito Manager: {u.reviewNote}
                      </div>
                    ) : null}
                  </div>

                  {u.status === 'pending' ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingUnavail(u);
                          setModalError(null);
                          setUnavailModalOpen(true);
                        }}
                      >
                        Modifica
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={actionBusyId === u.id}
                        onClick={() => void handleDeleteUnavailability(u.id)}
                      >
                        Annulla
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === 'swaps' ? (
        <div className="list-stack">
          <section className="panel">
            <div className="panel-header">
              <h2 className="section-title">Proposte ricevute ({incomingProposals.length})</h2>
            </div>
            <div className="panel-body">
              {incomingProposals.length === 0 ? (
                <EmptyState
                  title="Nessuna proposta da valutare"
                  description="Quando un collega ti propone uno scambio o una cessione, apparirà qui."
                />
              ) : (
                <div className="list-stack">
                  {incomingProposals.map((sw) => {
                    const preview = evaluateIncomingSwapForEmployee({
                      employee: profile,
                      incomingShift: shiftsById.get(sw.shiftId),
                      outgoingShift: sw.targetShiftId
                        ? (shiftsById.get(sw.targetShiftId) ?? null)
                        : null,
                      employeeShifts,
                      approvedUnavailabilities,
                      loadedWeekMondays,
                    });

                    return (
                      <div key={sw.id} className="item-card">
                        <div className="item-card-row">
                          <div>
                            <strong>Da: {nameOf(sw.requesterId)}</strong>
                            <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                              Turno offerto: {formatShiftRef(sw.shiftId)}
                              {sw.targetShiftId
                                ? ` ↔ In cambio del tuo: ${formatShiftRef(sw.targetShiftId)}`
                                : ''}
                            </div>
                            {sw.note ? (
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                                Nota: {sw.note}
                              </div>
                            ) : null}
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={actionBusyId === sw.id}
                              onClick={() => void handleRespondSwap(sw.id, false)}
                            >
                              Rifiuta
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={actionBusyId === sw.id}
                              onClick={() => void handleRespondSwap(sw.id, true)}
                            >
                              Accetta proposta
                            </button>
                          </div>
                        </div>
                        <IncomingSwapPreviewBox evaluation={preview} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2 className="section-title">Le mie proposte ({myProposals.length})</h2>
            </div>
            <div className="panel-body">
              {myProposals.length === 0 ? (
                <EmptyState
                  title="Nessuna proposta inviata"
                  description="Puoi proporre uno scambio o cedere un turno futuro dalla scheda I miei turni."
                />
              ) : (
                <div className="list-stack">
                  {myProposals.map((sw) => {
                    const canCancel =
                      sw.status === 'open' ||
                      sw.status === 'pending_colleague' ||
                      sw.status === 'pending_manager';
                    return (
                      <div key={sw.id} className="item-card">
                        <div className="item-card-row">
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong>
                                {sw.targetEmployeeId
                                  ? `Verso: ${nameOf(sw.targetEmployeeId)}`
                                  : 'Cessione aperta al team'}
                              </strong>
                              {renderSwapStatus(sw.status)}
                            </div>
                            <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                              {formatShiftRef(sw.shiftId)}
                              {sw.targetShiftId ? ` ↔ ${formatShiftRef(sw.targetShiftId)}` : ''}
                            </div>
                            {sw.reviewNote ? (
                              <div style={{ fontSize: 12, color: 'var(--text-primary)', marginTop: 4 }}>
                                Esito Manager: {sw.reviewNote}
                              </div>
                            ) : null}
                          </div>

                          {canCancel ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={actionBusyId === sw.id}
                              onClick={() => void handleCancelSwap(sw.id)}
                            >
                              Ritira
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
        </div>
      ) : openBoard.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="Bacheca turni liberi vuota"
            description="Al momento nessun collega ha messo a disposizione un turno."
          />
        </div>
      ) : (
        <div className="list-stack">
          {openBoard.map((sw) => {
            const preview = evaluateIncomingSwapForEmployee({
              employee: profile,
              incomingShift: shiftsById.get(sw.shiftId),
              outgoingShift: null,
              employeeShifts,
              approvedUnavailabilities,
              loadedWeekMondays,
            });

            return (
              <div key={sw.id} className="item-card">
                <div className="item-card-row">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong>Offerto da: {nameOf(sw.requesterId)}</strong>
                      <Badge tone="accent">Disponibile</Badge>
                    </div>
                    <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                      {formatShiftRef(sw.shiftId)}
                    </div>
                    {sw.note ? (
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {sw.note}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={actionBusyId === sw.id}
                    onClick={() => void handleClaimOpenSwap(sw.id)}
                  >
                    Mi propongo
                  </button>
                </div>
                <IncomingSwapPreviewBox evaluation={preview} />
              </div>
            );
          })}
        </div>
      )}

      <UnavailabilityModal
        isOpen={unavailModalOpen}
        editing={editingUnavail}
        busy={modalBusy}
        errorMessage={modalError}
        employeeId={profile.id}
        existingUnavailabilities={unavailabilities}
        employeeShifts={combinedModalShifts}
        loadedRanges={combinedModalLoadedRanges}
        shiftsLoading={modalShiftsLoading}
        shiftsFetchError={modalShiftsFetchError}
        onPeriodChange={handleModalPeriodChange}
        onClose={() => setUnavailModalOpen(false)}
        onSubmit={(payload) => void handleSaveUnavailability(payload)}
      />
    </>
  );
}
