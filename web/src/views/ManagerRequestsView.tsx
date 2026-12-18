import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  addDaysIso,
  formatIsoDateShort,
  formatRomeDateKey,
  formatRomeTime,
  toRomeIsoTimestamp,
} from '../lib/dates';
import {
  buildShiftFetchPlan,
  evaluateManagerSwapReview,
  evaluateManagerUnavailabilityReview,
  type DateIsoRange,
} from '../lib/managerReviewChecks';
import {
  DEFAULT_HISTORY_FILTERS,
  filterHistorySwaps,
  filterHistoryUnavailabilities,
  hasActiveHistoryFilters,
  type HistoryCategoryFilter,
  type HistoryFilters,
  type HistoryStatusFilter,
} from '../lib/requestHistory';
import { listShiftsByIds, listShiftsForEmployeesInRange } from '../services/shifts';
import { listShiftSwapRequests, reviewShiftSwap } from '../services/swaps';
import { listAllProfilesForManager, listDepartments } from '../services/team';
import { listUnavailabilities, reviewUnavailability } from '../services/unavailabilities';
import type {
  Department,
  Profile,
  Shift,
  ShiftSwapRequest,
  Unavailability,
} from '../types/domain';
import {
  ManagerSwapPreviewBox,
  ManagerUnavailabilityPreviewBox,
} from '../components/ManagerReviewPreviewCard';
import { ReviewDecisionModal } from '../components/ReviewDecisionModal';
import { AlertBanner, Badge, EmptyState, LoadingSkeleton } from '../components/ui';

type ReviewTarget =
  | {
      readonly kind: 'unavailability';
      readonly item: Unavailability;
      readonly decision: 'approved' | 'rejected';
    }
  | {
      readonly kind: 'swap';
      readonly item: ShiftSwapRequest;
      readonly decision: 'approved' | 'rejected';
    };

function parseHistoryStatusFilter(value: string): HistoryStatusFilter {
  switch (value) {
    case 'approved':
    case 'rejected':
    case 'cancelled':
      return value;
    default:
      return 'all';
  }
}

function parseHistoryCategoryFilter(value: string): HistoryCategoryFilter {
  switch (value) {
    case 'swaps':
    case 'unavailabilities':
      return value;
    default:
      return 'all';
  }
}

export function ManagerRequestsView({
  refreshToken,
  onMutated,
}: {
  refreshToken: number;
  onMutated: () => void;
}) {
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);
  const [profiles, setProfiles] = useState<readonly Profile[]>([]);
  const [departments, setDepartments] = useState<readonly Department[]>([]);
  const [unavailabilities, setUnavailabilities] = useState<readonly Unavailability[]>([]);
  const [swaps, setSwaps] = useState<readonly ShiftSwapRequest[]>([]);
  const [shiftsById, setShiftsById] = useState<ReadonlyMap<string, Shift>>(new Map());
  const [extendedShifts, setExtendedShifts] = useState<readonly Shift[]>([]);
  const [loadedRanges, setLoadedRanges] = useState<readonly DateIsoRange[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);

    const [profRes, deptRes, unavailRes, swapRes] = await Promise.all([
      listAllProfilesForManager(controller.signal),
      listDepartments(controller.signal),
      listUnavailabilities(controller.signal),
      listShiftSwapRequests(controller.signal),
    ]);

    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    const firstFailure = [profRes, deptRes, unavailRes, swapRes].find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      if (firstFailure.error.code !== 'ABORTED') {
        setErrorMsg(firstFailure.error.message);
      }
      setLoading(false);
      return;
    }

    if (!profRes.ok || !deptRes.ok || !unavailRes.ok || !swapRes.ok) {
      setLoading(false);
      return;
    }

    const ids = new Set<string>();
    for (const sw of swapRes.value) {
      ids.add(sw.shiftId);
      if (sw.targetShiftId) {
        ids.add(sw.targetShiftId);
      }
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

    const nextShiftsById = new Map(shiftsRes.value.map((s) => [s.id, s]));

    setProfiles(profRes.value);
    setDepartments(deptRes.value);
    setUnavailabilities(unavailRes.value);
    setSwaps(swapRes.value);
    setShiftsById(nextShiftsById);

    const pendingSwaps = swapRes.value.filter((s) => s.status === 'pending_manager');
    const pendingUnavailsForPlan = unavailRes.value.filter((u) => u.status === 'pending');
    const plan = buildShiftFetchPlan({
      pendingSwaps,
      pendingUnavails: pendingUnavailsForPlan,
      shiftsById: nextShiftsById,
    });

    if (plan.employeeIds.length > 0 && plan.ranges.length > 0) {
      const rangeResults = await Promise.all(
        plan.ranges.map((r) =>
          listShiftsForEmployeesInRange(
            plan.employeeIds,
            toRomeIsoTimestamp(r.startDate, '00:00'),
            toRomeIsoTimestamp(addDaysIso(r.endDate, 1), '00:00'),
            controller.signal,
          ),
        ),
      );

      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }

      const abortedAux = rangeResults.some(
        (res) => !res.ok && res.error.code === 'ABORTED',
      );
      if (abortedAux) {
        return;
      }

      const allAuxOk = rangeResults.every((res) => res.ok);
      if (allAuxOk) {
        const merged = new Map<string, Shift>();
        for (const res of rangeResults) {
          if (res.ok) {
            for (const s of res.value) {
              merged.set(s.id, s);
            }
          }
        }
        setExtendedShifts([...merged.values()]);
        setLoadedRanges(plan.ranges);
      } else {
        setExtendedShifts([]);
        setLoadedRanges([]);
      }
    } else {
      setExtendedShifts([]);
      setLoadedRanges([]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, [loadData, refreshToken]);

  const profilesById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles],
  );

  const departmentsById = useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments],
  );

  const allShifts = useMemo(() => {
    const merged = new Map<string, Shift>();
    for (const s of extendedShifts) {
      merged.set(s.id, s);
    }
    for (const s of shiftsById.values()) {
      if (!merged.has(s.id)) {
        merged.set(s.id, s);
      }
    }
    return [...merged.values()];
  }, [extendedShifts, shiftsById]);

  const approvedUnavailabilities = useMemo(
    () => unavailabilities.filter((u) => u.status === 'approved'),
    [unavailabilities],
  );

  const nameOf = (id: string | null) =>
    (id ? profilesById.get(id)?.fullName : null) ?? 'Non assegnato';

  const formatShiftRef = (shiftId: string | null) => {
    if (!shiftId) return null;
    const s = shiftsById.get(shiftId);
    if (!s) return 'Turno rimosso';
    return `${formatIsoDateShort(formatRomeDateKey(s.startsAt))} ${formatRomeTime(s.startsAt)}–${formatRomeTime(s.endsAt)}`;
  };

  const pendingUnavails = unavailabilities.filter((u) => u.status === 'pending');
  const historyUnavails = useMemo(
    () => unavailabilities.filter((u) => u.status !== 'pending'),
    [unavailabilities],
  );

  const pendingManagerSwaps = swaps.filter((s) => s.status === 'pending_manager');
  const waitingColleagueCount = swaps.filter(
    (s) => s.status === 'pending_colleague' || s.status === 'open',
  ).length;
  const historySwaps = useMemo(
    () =>
      swaps.filter(
        (s) =>
          s.status !== 'pending_manager' && s.status !== 'pending_colleague' && s.status !== 'open',
      ),
    [swaps],
  );

  const filteredHistorySwaps = useMemo(
    () => filterHistorySwaps(historySwaps, profilesById, historyFilters),
    [historySwaps, profilesById, historyFilters],
  );
  const filteredHistoryUnavails = useMemo(
    () => filterHistoryUnavailabilities(historyUnavails, profilesById, historyFilters),
    [historyUnavails, profilesById, historyFilters],
  );
  const totalHistoryCount = historySwaps.length + historyUnavails.length;
  const filteredHistoryCount = filteredHistorySwaps.length + filteredHistoryUnavails.length;
  const historyFiltersActive = hasActiveHistoryFilters(historyFilters);
  const resetHistoryFilters = () => setHistoryFilters(DEFAULT_HISTORY_FILTERS);

  const handleConfirmReview = async (reviewNote: string | null) => {
    if (!reviewTarget) return;
    setReviewBusy(true);
    setReviewError(null);

    const res =
      reviewTarget.kind === 'unavailability'
        ? await reviewUnavailability(reviewTarget.item.id, reviewTarget.decision, reviewNote)
        : await reviewShiftSwap(reviewTarget.item.id, reviewTarget.decision, reviewNote);

    setReviewBusy(false);

    if (!res.ok) {
      setReviewError(res.error.message);
      return;
    }

    setReviewTarget(null);
    setFeedback({
      tone: 'ok',
      text:
        reviewTarget.decision === 'approved'
          ? 'Richiesta approvata e registrata.'
          : 'Richiesta rifiutata con motivazione.',
    });
    void loadData();
    onMutated();
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'approved':
        return <Badge tone="ok">Approvata</Badge>;
      case 'rejected':
        return <Badge tone="danger">Rifiutata</Badge>;
      case 'declined_by_colleague':
        return <Badge tone="danger">Rifiutata dal collega</Badge>;
      case 'cancelled':
        return <Badge tone="neutral">Annullata</Badge>;
      case 'pending_manager':
        return <Badge tone="warn">Da approvare</Badge>;
      default:
        return <Badge tone="warn">In attesa</Badge>;
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Richieste e revisioni</h1>
          <p className="page-subtitle">
            Approvazioni atomiche su ferie, permessi orari e cambi turno già accettati dai colleghi.
          </p>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={`segmented-btn ${tab === 'pending' ? 'active' : ''}`}
            onClick={() => setTab('pending')}
          >
            <span>Da gestire</span>
            <Badge tone="warn">{pendingUnavails.length + pendingManagerSwaps.length}</Badge>
          </button>
          <button
            type="button"
            className={`segmented-btn ${tab === 'history' ? 'active' : ''}`}
            onClick={() => setTab('history')}
          >
            Storico
          </button>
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

      {tab === 'pending' && waitingColleagueCount > 0 ? (
        <AlertBanner
          tone="info"
          message={`${waitingColleagueCount} proposte di cambio/cessione turno sono in attesa di conferma da parte di un collega prima di passare alla tua revisione.`}
        />
      ) : null}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : tab === 'pending' ? (
        <div className="list-stack">
          <section className="panel">
            <div className="panel-header">
              <h2 className="section-title">Cambi e cessioni turno ({pendingManagerSwaps.length})</h2>
            </div>
            <div className="panel-body">
              {pendingManagerSwaps.length === 0 ? (
                <EmptyState
                  title="Nessun cambio turno da revisionare"
                  description="Quando un collega accetta una proposta o si candida in bacheca, la richiesta apparirà qui."
                />
              ) : (
                <div className="list-stack">
                  {pendingManagerSwaps.map((sw) => {
                    const swapEvaluation = evaluateManagerSwapReview({
                      swap: sw,
                      shiftsById,
                      profilesById,
                      allShifts,
                      approvedUnavailabilities,
                      loadedRanges,
                    });
                    return (
                      <div key={sw.id} className="item-card">
                        <div className="item-card-row">
                          <div>
                            <div style={{ fontWeight: 600 }}>
                              {nameOf(sw.requesterId)} → {nameOf(sw.targetEmployeeId)}
                            </div>
                            <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                              Turno ceduto: {formatShiftRef(sw.shiftId)}
                              {sw.targetShiftId
                                ? ` ↔ Cambio con: ${formatShiftRef(sw.targetShiftId)}`
                                : ' (Cessione singola)'}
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
                              onClick={() => {
                                setReviewError(null);
                                setReviewTarget({ kind: 'swap', item: sw, decision: 'rejected' });
                              }}
                            >
                              Rifiuta
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setReviewError(null);
                                setReviewTarget({ kind: 'swap', item: sw, decision: 'approved' });
                              }}
                            >
                              Approva cambio
                            </button>
                          </div>
                        </div>
                        <ManagerSwapPreviewBox
                          evaluation={swapEvaluation}
                          requesterName={nameOf(sw.requesterId)}
                          targetName={nameOf(sw.targetEmployeeId)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2 className="section-title">
                Ferie, permessi e indisponibilità ({pendingUnavails.length})
              </h2>
            </div>
            <div className="panel-body">
              {pendingUnavails.length === 0 ? (
                <EmptyState
                  title="Nessuna assenza in attesa"
                  description="Tutte le richieste di ferie, permessi e indisponibilità sono state evase."
                />
              ) : (
                <div className="list-stack">
                  {pendingUnavails.map((u) => {
                    const unavailEvaluation = evaluateManagerUnavailabilityReview({
                      unavailability: u,
                      employee: profilesById.get(u.employeeId),
                      profilesById,
                      departmentsById,
                      allShifts,
                      allUnavailabilities: unavailabilities,
                      loadedRanges,
                    });
                    return (
                      <div key={u.id} className="item-card">
                        <div className="item-card-row">
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong>{nameOf(u.employeeId)}</strong>
                              <Badge tone="accent">{u.kind}</Badge>
                            </div>
                            <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                              {formatIsoDateShort(u.startDate)}
                              {u.endDate !== u.startDate
                                ? ` – ${formatIsoDateShort(u.endDate)}`
                                : ''}
                              {u.startTime && u.endTime ? ` · ${u.startTime}–${u.endTime}` : ' · Giornata intera'}
                            </div>
                            {u.reason ? (
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                                {u.reason}
                              </div>
                            ) : null}
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => {
                                setReviewError(null);
                                setReviewTarget({
                                  kind: 'unavailability',
                                  item: u,
                                  decision: 'rejected',
                                });
                              }}
                            >
                              Rifiuta
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setReviewError(null);
                                setReviewTarget({
                                  kind: 'unavailability',
                                  item: u,
                                  decision: 'approved',
                                });
                              }}
                            >
                              Approva
                            </button>
                          </div>
                        </div>
                        <ManagerUnavailabilityPreviewBox evaluation={unavailEvaluation} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="list-stack">
          {totalHistoryCount > 0 ? (
            <section className="panel" aria-label="Filtri storico richieste">
              <div className="team-filters" style={{ borderBottom: 0 }}>
                <input
                  type="search"
                  className="input team-filter-search"
                  aria-label="Cerca nello storico per collaboratore, tipo o nota"
                  placeholder="Cerca collaboratore, tipo o nota..."
                  value={historyFilters.searchQuery}
                  onChange={(e) =>
                    setHistoryFilters((prev) => ({ ...prev, searchQuery: e.target.value }))
                  }
                />
                <select
                  className="select team-filter-dept"
                  aria-label="Filtra storico per esito"
                  value={historyFilters.status}
                  onChange={(e) =>
                    setHistoryFilters((prev) => ({
                      ...prev,
                      status: parseHistoryStatusFilter(e.target.value),
                    }))
                  }
                >
                  <option value="all">Tutti gli esiti</option>
                  <option value="approved">Approvate</option>
                  <option value="rejected">Rifiutate</option>
                  <option value="cancelled">Annullate</option>
                </select>
                <select
                  className="select team-filter-dept"
                  aria-label="Filtra storico per categoria"
                  value={historyFilters.category}
                  onChange={(e) =>
                    setHistoryFilters((prev) => ({
                      ...prev,
                      category: parseHistoryCategoryFilter(e.target.value),
                    }))
                  }
                >
                  <option value="all">Tutte le categorie</option>
                  <option value="swaps">Solo cambi turno</option>
                  <option value="unavailabilities">Solo assenze e permessi</option>
                </select>
                {historyFiltersActive ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={resetHistoryFilters}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Reimposta</span>
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {totalHistoryCount > 0 && filteredHistoryCount === 0 ? (
            <section className="panel">
              <div className="panel-body">
                <EmptyState
                  title="Nessuna richiesta trovata"
                  description="Nessuna richiesta storica corrisponde ai filtri selezionati."
                  action={
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={resetHistoryFilters}
                    >
                      Reimposta filtri
                    </button>
                  }
                />
              </div>
            </section>
          ) : (
            <>
              {historyFilters.category !== 'unavailabilities' ? (
                <section className="panel">
                  <div className="panel-header">
                    <h2 className="section-title">
                      Storico cambi turno (
                      {historyFiltersActive
                        ? `${filteredHistorySwaps.length} su ${historySwaps.length}`
                        : historySwaps.length}
                      )
                    </h2>
                  </div>
                  <div className="panel-body">
                    {filteredHistorySwaps.length === 0 ? (
                      <EmptyState
                        title="Nessuno storico"
                        description={
                          historySwaps.length === 0
                            ? 'Non ci sono cambi turno conclusi.'
                            : 'Nessun cambio turno corrisponde ai filtri selezionati.'
                        }
                      />
                    ) : (
                      <div className="list-stack">
                        {filteredHistorySwaps.map((sw) => (
                          <div key={sw.id} className="item-card">
                            <div className="item-card-row">
                              <div>
                                <strong>
                                  {nameOf(sw.requesterId)} → {nameOf(sw.targetEmployeeId)}
                                </strong>
                                <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                  {formatShiftRef(sw.shiftId)}
                                  {sw.targetShiftId ? ` ↔ ${formatShiftRef(sw.targetShiftId)}` : ''}
                                </div>
                                {sw.reviewNote ? (
                                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                                    Esito: {sw.reviewNote}
                                  </div>
                                ) : null}
                              </div>
                              {renderStatusBadge(sw.status)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              ) : null}

              {historyFilters.category !== 'swaps' ? (
                <section className="panel">
                  <div className="panel-header">
                    <h2 className="section-title">
                      Storico assenze e permessi (
                      {historyFiltersActive
                        ? `${filteredHistoryUnavails.length} su ${historyUnavails.length}`
                        : historyUnavails.length}
                      )
                    </h2>
                  </div>
                  <div className="panel-body">
                    {filteredHistoryUnavails.length === 0 ? (
                      <EmptyState
                        title="Nessuno storico"
                        description={
                          historyUnavails.length === 0
                            ? 'Non ci sono assenze già revisionate.'
                            : 'Nessuna assenza o permesso corrisponde ai filtri selezionati.'
                        }
                      />
                    ) : (
                      <div className="list-stack">
                        {filteredHistoryUnavails.map((u) => (
                          <div key={u.id} className="item-card">
                            <div className="item-card-row">
                              <div>
                                <strong>{nameOf(u.employeeId)}</strong> · {u.kind}
                                <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                  {formatIsoDateShort(u.startDate)}
                                  {u.endDate !== u.startDate ? ` – ${formatIsoDateShort(u.endDate)}` : ''}
                                  {u.startTime && u.endTime ? ` (${u.startTime}–${u.endTime})` : ''}
                                </div>
                                {u.reviewNote ? (
                                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                                    Nota revisione: {u.reviewNote}
                                  </div>
                                ) : null}
                              </div>
                              {renderStatusBadge(u.status)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              ) : null}
            </>
          )}
        </div>
      )}

      <ReviewDecisionModal
        isOpen={reviewTarget !== null}
        title={
          reviewTarget?.decision === 'approved' ? 'Conferma approvazione' : 'Rifiuta richiesta'
        }
        summary={
          reviewTarget?.kind === 'swap'
            ? `Richiesta di ${nameOf(reviewTarget.item.requesterId)} verso ${nameOf(reviewTarget.item.targetEmployeeId)} (${formatShiftRef(reviewTarget.item.shiftId)}).`
            : reviewTarget
              ? `${nameOf(reviewTarget.item.employeeId)} — ${reviewTarget.item.kind} (${formatIsoDateShort(reviewTarget.item.startDate)}).`
              : ''
        }
        decision={reviewTarget?.decision ?? 'approved'}
        busy={reviewBusy}
        errorMessage={reviewError}
        onClose={() => setReviewTarget(null)}
        onSubmit={(note) => void handleConfirmReview(note)}
      />
    </>
  );
}
