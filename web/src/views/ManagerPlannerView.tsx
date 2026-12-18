import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Plus,
  Printer,
} from 'lucide-react';
import { buildWeeklyHoursCsv, downloadCsvFile } from '../lib/csvExport';
import {
  addDaysIso,
  computeEmployeeWeekHours,
  formatHours,
  formatIsoDateShort,
  formatIsoDayShort,
  formatRomeDateKey,
  formatRomeTime,
  getIsoWeekMonday,
  getWeekDays,
} from '../lib/dates';
import { resolveTabNavigationIndex } from '../lib/a11y';
import { normalizeCopySkipReason, simulateCopyPreviousWeek } from '../lib/copyWeekChecks';
import { computeWeeklyCoverage, type DailyCoverageSummary } from '../lib/plannerCoverage';
import {
  copyPreviousWeekShifts,
  createShift,
  deleteShift,
  listShiftsForWeek,
  updateShift,
} from '../services/shifts';
import {
  listAllProfilesForManager,
  listDepartments,
  listOperationalRoles,
} from '../services/team';
import { listApprovedUnavailabilitiesForWeek } from '../services/unavailabilities';
import type {
  CopyWeekResult,
  Department,
  OperationalRole,
  Profile,
  Shift,
  Unavailability,
} from '../types/domain';
import { ShiftModal, type ShiftFormSubmitPayload } from '../components/ShiftModal';
import {
  AlertBanner,
  Badge,
  EmptyState,
  LoadingSkeleton,
  Modal,
} from '../components/ui';

function getActivePeriodChips(day: DailyCoverageSummary) {
  return [
    { key: 'morning', code: 'M', count: day.periods.morning, title: 'Mattina (05:00–12:59)' },
    { key: 'afternoon', code: 'P', count: day.periods.afternoon, title: 'Pomeriggio (13:00–20:59)' },
    { key: 'night', code: 'N', count: day.periods.night, title: 'Notte (21:00–04:59)' },
  ].filter((item) => item.count > 0);
}

function formatAbsenceSummary(day: DailyCoverageSummary): string | null {
  if (day.fullDayAbsentCount === 0 && day.hourlyLeaveCount === 0) {
    return null;
  }
  if (day.fullDayAbsentCount > 0 && day.hourlyLeaveCount > 0) {
    return `${day.fullDayAbsentCount} ass. · ${day.hourlyLeaveCount} perm.`;
  }
  if (day.fullDayAbsentCount > 0) {
    return `${day.fullDayAbsentCount} ass.`;
  }
  return `${day.hourlyLeaveCount} perm.`;
}

function formatAbsenceTitle(day: DailyCoverageSummary): string {
  const parts: string[] = [];
  if (day.fullDayAbsentCount > 0) {
    parts.push(`${day.fullDayAbsentCount} assenze giornata intera`);
  }
  if (day.hourlyLeaveCount > 0) {
    parts.push(`${day.hourlyLeaveCount} permessi orari`);
  }
  return parts.join(', ');
}

function PeriodChipsRow({ day }: { day: DailyCoverageSummary }) {
  const chips = getActivePeriodChips(day);
  if (chips.length === 0) {
    return null;
  }
  return (
    <div className="matrix-footer-periods">
      {chips.map((chip) => (
        <span key={chip.key} className="period-chip mono tabular" title={chip.title}>
          {chip.code} {chip.count}
        </span>
      ))}
    </div>
  );
}

export function ManagerPlannerView({
  currentUserId,
  refreshToken,
  onMutated,
}: {
  currentUserId: string;
  refreshToken: number;
  onMutated: () => void;
}) {
  const todayIso = formatRomeDateKey(new Date());
  const [weekMonday, setWeekMonday] = useState(() => getIsoWeekMonday(todayIso));
  const [mobileDayIso, setMobileDayIso] = useState(todayIso);
  const [selectedDeptId, setSelectedDeptId] = useState<string>('all');

  const [profiles, setProfiles] = useState<readonly Profile[]>([]);
  const [departments, setDepartments] = useState<readonly Department[]>([]);
  const [roles, setRoles] = useState<readonly OperationalRole[]>([]);
  const [shifts, setShifts] = useState<readonly Shift[]>([]);
  const [unavailabilities, setUnavailabilities] = useState<readonly Unavailability[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(
    null,
  );

  // Modale turno
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [modalEmpId, setModalEmpId] = useState('');
  const [modalDateIso, setModalDateIso] = useState(todayIso);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Copia settimana precedente
  const [copyConfirmOpen, setCopyConfirmOpen] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyReport, setCopyReport] = useState<CopyWeekResult | null>(null);
  const [prevWeekShifts, setPrevWeekShifts] = useState<readonly Shift[]>([]);
  const [copyPreviewLoading, setCopyPreviewLoading] = useState(false);
  const [copyPreviewError, setCopyPreviewError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const fetchControllerRef = useRef<AbortController | null>(null);
  const dayTabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const weekDays = getWeekDays(weekMonday);
  const weekSunday = weekDays[6] ?? addDaysIso(weekMonday, 6);
  const selectedDayIndex = weekDays.indexOf(mobileDayIso);
  const activeTabIndex = selectedDayIndex >= 0 ? selectedDayIndex : 0;
  const defaultCreateDate = todayIso >= weekMonday && todayIso <= weekSunday ? todayIso : weekMonday;

  useEffect(() => {
    if (mobileDayIso < weekMonday || mobileDayIso > weekSunday) {
      setMobileDayIso(weekMonday);
    }
  }, [weekMonday, weekSunday, mobileDayIso]);

  const loadData = useCallback(async () => {
    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;

    setLoading(true);
    setLoadError(null);

    const [profRes, deptRes, roleRes, shiftRes, unavailRes] = await Promise.all([
      listAllProfilesForManager(controller.signal),
      listDepartments(controller.signal),
      listOperationalRoles(controller.signal),
      listShiftsForWeek(weekMonday, controller.signal),
      listApprovedUnavailabilitiesForWeek(weekMonday, addDaysIso(weekSunday, 1), controller.signal),
    ]);

    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    const firstFailure = [profRes, deptRes, roleRes, shiftRes, unavailRes].find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      if (firstFailure.error.code !== 'ABORTED') {
        setLoadError(firstFailure.error.message);
      }
      setLoading(false);
      return;
    }

    if (profRes.ok) setProfiles(profRes.value);
    if (deptRes.ok) setDepartments(deptRes.value);
    if (roleRes.ok) setRoles(roleRes.value);
    if (shiftRes.ok) setShifts(shiftRes.value);
    if (unavailRes.ok) setUnavailabilities(unavailRes.value);
    setLoading(false);
  }, [weekMonday, weekSunday]);

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
      fetchControllerRef.current?.abort();
    };
  }, [loadData, refreshToken]);

  useEffect(() => {
    if (!copyConfirmOpen) {
      setPrevWeekShifts([]);
      setCopyPreviewLoading(false);
      setCopyPreviewError(null);
      return;
    }

    const controller = new AbortController();
    setCopyPreviewLoading(true);
    setCopyPreviewError(null);

    void listShiftsForWeek(addDaysIso(weekMonday, -7), controller.signal).then((res) => {
      if (controller.signal.aborted) {
        return;
      }
      setCopyPreviewLoading(false);
      if (!res.ok) {
        if (res.error.code !== 'ABORTED') {
          setCopyPreviewError(res.error.message);
        }
        setPrevWeekShifts([]);
        return;
      }
      setPrevWeekShifts(res.value);
    });

    return () => {
      controller.abort();
    };
  }, [copyConfirmOpen, weekMonday]);

  const copyDeptParam = selectedDeptId === 'all' ? null : selectedDeptId;
  const copyDeptName = useMemo(() => {
    if (selectedDeptId === 'all') {
      return 'Tutti i reparti';
    }
    return departments.find((d) => d.id === selectedDeptId)?.name ?? 'Reparto selezionato';
  }, [departments, selectedDeptId]);

  const copyPreview = useMemo(() => {
    if (!copyConfirmOpen || copyPreviewLoading || copyPreviewError !== null) {
      return null;
    }
    return simulateCopyPreviousWeek({
      targetWeekMonday: weekMonday,
      departmentId: copyDeptParam,
      employees: profiles,
      previousWeekShifts: prevWeekShifts,
      targetWeekShifts: shifts,
      approvedUnavailabilities: unavailabilities,
    });
  }, [
    copyConfirmOpen,
    copyPreviewLoading,
    copyPreviewError,
    weekMonday,
    copyDeptParam,
    profiles,
    prevWeekShifts,
    shifts,
    unavailabilities,
  ]);

  const activeEmployees = useMemo(
    () =>
      profiles.filter((p) => {
        if (!p.isActive) return false;
        if (selectedDeptId !== 'all' && p.departmentId !== selectedDeptId) return false;
        return true;
      }),
    [profiles, selectedDeptId],
  );

  const coverage = useMemo(
    () =>
      computeWeeklyCoverage({
        weekMonday,
        employees: activeEmployees,
        shifts,
        unavailabilities,
      }),
    [weekMonday, activeEmployees, shifts, unavailabilities],
  );

  const mobileDaySummary = coverage.byDate.get(mobileDayIso);
  const mobileDayAbsence = mobileDaySummary ? formatAbsenceSummary(mobileDaySummary) : null;
  const mobileDayHasPeriods =
    mobileDaySummary !== undefined &&
    (mobileDaySummary.periods.morning > 0 ||
      mobileDaySummary.periods.afternoon > 0 ||
      mobileDaySummary.periods.night > 0);

  const deptMap = new Map(departments.map((d) => [d.id, d.name]));

  const openCreateModal = (employeeId: string, dateIso: string) => {
    setEditingShift(null);
    setModalEmpId(employeeId);
    setModalDateIso(dateIso);
    setModalError(null);
    setShiftModalOpen(true);
  };

  const openEditModal = (shift: Shift) => {
    setEditingShift(shift);
    setModalEmpId(shift.employeeId);
    setModalDateIso(formatRomeDateKey(shift.startsAt));
    setModalError(null);
    setShiftModalOpen(true);
  };

  const handleSaveShift = async (payload: ShiftFormSubmitPayload) => {
    setModalBusy(true);
    setModalError(null);

    const res = editingShift
      ? await updateShift(editingShift.id, payload)
      : await createShift({ ...payload, createdBy: currentUserId });

    setModalBusy(false);

    if (!res.ok) {
      setModalError(res.error.message);
      return;
    }

    setShiftModalOpen(false);
    setFeedback({
      tone: 'ok',
      text: editingShift ? 'Turno aggiornato correttamente.' : 'Turno assegnato correttamente.',
    });
    void loadData();
    onMutated();
  };

  const handleDeleteShift = async (shiftId: string) => {
    setModalBusy(true);
    setModalError(null);
    const res = await deleteShift(shiftId);
    setModalBusy(false);

    if (!res.ok) {
      setModalError(res.error.message);
      return;
    }

    setShiftModalOpen(false);
    setFeedback({ tone: 'ok', text: 'Turno eliminato.' });
    void loadData();
    onMutated();
  };

  const handleCopyPreviousWeek = async () => {
    setCopyBusy(true);
    const deptParam = selectedDeptId === 'all' ? null : selectedDeptId;
    const res = await copyPreviousWeekShifts(weekMonday, deptParam);
    setCopyBusy(false);
    setCopyConfirmOpen(false);

    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }

    setCopyReport(res.value);
    void loadData();
    onMutated();
  };

  const getCellUnavailabilities = (employeeId: string, dayIso: string) =>
    unavailabilities.filter(
      (u) => u.employeeId === employeeId && u.startDate <= dayIso && u.endDate >= dayIso,
    );

  const getCellShifts = (employeeId: string, dayIso: string) =>
    shifts.filter((s) => s.employeeId === employeeId && formatRomeDateKey(s.startsAt) === dayIso);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Pianificazione settimanale</h1>
          <p className="page-subtitle tabular">
            Settimana {formatIsoDateShort(weekMonday)} – {formatIsoDateShort(weekSunday)} (Lunedì–Domenica)
          </p>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-secondary no-print"
            onClick={() => window.print()}
            disabled={loading || activeEmployees.length === 0}
            title="Stampa la pianificazione settimanale in formato A4 orizzontale"
          >
            <Printer size={14} aria-hidden="true" />
            <span>Stampa</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary no-print"
            onClick={() => {
              const csv = buildWeeklyHoursCsv({
                weekMonday,
                weekSunday,
                departmentLabel: copyDeptName,
                employees: activeEmployees,
                departments,
                shifts,
                unavailabilities,
              });
              downloadCsvFile(csv, `consuntivo-ore-${weekMonday}.csv`);
            }}
            disabled={loading || activeEmployees.length === 0}
            title="Esporta consuntivo settimanale ore in formato CSV compatibile con Excel"
          >
            <Download size={14} aria-hidden="true" />
            <span>Esporta CSV</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setCopyConfirmOpen(true)}
            disabled={loading || activeEmployees.length === 0}
          >
            <Copy size={14} aria-hidden="true" />
            <span>Copia settimana prec.</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openCreateModal(activeEmployees[0]?.id ?? '', defaultCreateDate)}
            disabled={activeEmployees.length === 0}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Nuovo turno</span>
          </button>
        </div>
      </div>

      <div className="print-only-header">
        <h1>ShiftManager — Pianificazione settimanale</h1>
        <p>
          Settimana {formatIsoDateShort(weekMonday)} – {formatIsoDateShort(weekSunday)} ·{' '}
          {copyDeptName}
        </p>
      </div>

      <div className="toolbar">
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
            onClick={() => {
              const currMonday = getIsoWeekMonday(todayIso);
              setWeekMonday(currMonday);
              setMobileDayIso(todayIso);
            }}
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
        </div>

        <div className="toolbar-group">
          <label className="sr-only" htmlFor="planner-dept-filter">
            Filtra per reparto
          </label>
          <select
            id="planner-dept-filter"
            className="select"
            style={{ width: 'auto', minWidth: 180 }}
            value={selectedDeptId}
            onChange={(e) => setSelectedDeptId(e.target.value)}
          >
            <option value="all">Tutti i reparti</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {loadError ? <AlertBanner tone="danger" message={loadError} /> : null}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : activeEmployees.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="Nessun dipendente attivo in questo filtro"
            description="Attiva almeno un collaboratore nella sezione Team oppure cambia il filtro reparto."
          />
        </div>
      ) : (
        <>
          <div className="planner-summary-strip" aria-label="Riepilogo copertura settimanale">
            <div className="planner-summary-main">
              <span className="planner-summary-item">
                <Clock size={14} aria-hidden="true" />
                <span className="mono tabular">
                  {coverage.totalShifts} {coverage.totalShifts === 1 ? 'turno' : 'turni'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="mono tabular">
                  {formatHours(coverage.totalScheduledHours)} / {formatHours(coverage.totalContractHours)}
                </span>
              </span>

              <Badge tone={coverage.uncoveredDays > 0 ? 'warn' : 'ok'}>
                {coverage.uncoveredDays > 0 ? (
                  <AlertTriangle size={12} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={12} aria-hidden="true" />
                )}
                <span className="mono tabular">
                  {coverage.uncoveredDays === 0 ? '0 scoperti' : `${coverage.uncoveredDays} scoperti`}
                </span>
              </Badge>
            </div>

            {coverage.atLimitEmployeeCount > 0 ||
            coverage.overContractOnlyEmployeeCount > 0 ||
            coverage.totalApprovedAbsenceDays > 0 ? (
              <div className="planner-summary-flags">
                {coverage.atLimitEmployeeCount > 0 ? (
                  <Badge tone="danger">
                    <span className="mono tabular">Al max {coverage.atLimitEmployeeCount}</span>
                  </Badge>
                ) : null}
                {coverage.overContractOnlyEmployeeCount > 0 ? (
                  <Badge tone="warn">
                    <span className="mono tabular">
                      In extra {coverage.overContractOnlyEmployeeCount}
                    </span>
                  </Badge>
                ) : null}
                {coverage.totalApprovedAbsenceDays > 0 ? (
                  <span
                    className="badge badge-neutral"
                    title={`${coverage.totalApprovedAbsenceDays} giorni di assenza approvata su ${coverage.employeesWithAbsenceCount} collaboratori`}
                  >
                    <CalendarOff size={12} aria-hidden="true" />
                    <span className="mono tabular">
                      Assenze {coverage.totalApprovedAbsenceDays}g
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Vista Desktop: Matrice Dipendenti x 7 giorni */}
          <div className="planner-desktop">
            <div className="matrix-scroll">
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th className="matrix-col-employee">Collaboratore / Ore</th>
                    {weekDays.map((dayIso) => {
                      const isToday = dayIso === todayIso;
                      return (
                        <th key={dayIso}>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: isToday ? 'var(--accent)' : undefined }}>
                              {formatIsoDayShort(dayIso)}
                            </span>
                            <span className="tabular">{formatIsoDateShort(dayIso)}</span>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {activeEmployees.map((emp) => {
                    const weekHours = computeEmployeeWeekHours(shifts, emp.id, weekMonday);
                    const overContract = weekHours > emp.contractWeeklyHours;
                    const nearLimit = weekHours >= emp.maxWeeklyHours;
                    const deptName = emp.departmentId ? deptMap.get(emp.departmentId) : null;

                    return (
                      <tr key={emp.id}>
                        <td className="matrix-col-employee">
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{emp.fullName}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {emp.jobRole}
                            {deptName ? ` · ${deptName}` : ''}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              marginTop: 6,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span className="mono" style={{ fontSize: 12 }}>
                              {formatHours(weekHours)} / {formatHours(emp.contractWeeklyHours)}
                            </span>
                            {nearLimit ? (
                              <Badge tone="danger">Max {formatHours(emp.maxWeeklyHours)}</Badge>
                            ) : overContract ? (
                              <Badge tone="warn">Extra</Badge>
                            ) : null}
                          </div>
                        </td>

                        {weekDays.map((dayIso) => {
                          const cellShifts = getCellShifts(emp.id, dayIso);
                          const cellUnavail = getCellUnavailabilities(emp.id, dayIso);
                          const isToday = dayIso === todayIso;

                          return (
                            <td
                              key={dayIso}
                              className={`matrix-day-cell ${isToday ? 'today-col' : ''}`}
                            >
                              <div className="cell-stack">
                                {cellUnavail.map((u) => (
                                  <div key={u.id} className="unavail-pill">
                                    <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>
                                      {u.kind}
                                    </div>
                                    {u.startTime && u.endTime ? (
                                      <div className="mono">
                                        {u.startTime}–{u.endTime}
                                      </div>
                                    ) : (
                                      <div>Tutto il giorno</div>
                                    )}
                                  </div>
                                ))}

                                {cellShifts.map((s) => (
                                  <button
                                    key={s.id}
                                    type="button"
                                    className="shift-pill"
                                    onClick={() => openEditModal(s)}
                                  >
                                    <span className="shift-pill-time">
                                      {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)}
                                    </span>
                                    <span className="shift-pill-role">
                                      {s.roleLabel ?? 'Generico'}
                                    </span>
                                  </button>
                                ))}

                                <button
                                  type="button"
                                  className="cell-add-btn"
                                  onClick={() => openCreateModal(emp.id, dayIso)}
                                  aria-label={`Aggiungi turno per ${emp.fullName} il ${dayIso}`}
                                >
                                  <Plus size={12} aria-hidden="true" />
                                  <span>Aggiungi</span>
                                </button>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" className="matrix-col-employee matrix-footer-label">
                      <div>Totale copertura</div>
                      <div className="matrix-footer-caption mono tabular">
                        {coverage.activeEmployeeCount}{' '}
                        {coverage.activeEmployeeCount === 1 ? 'risorsa' : 'risorse'}
                      </div>
                    </th>
                    {weekDays.map((dayIso) => {
                      const daySummary = coverage.byDate.get(dayIso);
                      const isToday = dayIso === todayIso;
                      if (!daySummary) {
                        return (
                          <td
                            key={dayIso}
                            className={`matrix-footer-cell ${isToday ? 'today-col' : ''}`}
                          />
                        );
                      }
                      const absenceNote = formatAbsenceSummary(daySummary);

                      return (
                        <td
                          key={dayIso}
                          className={`matrix-footer-cell ${isToday ? 'today-col' : ''}`}
                        >
                          <div className="matrix-footer-stack">
                            {daySummary.isUncovered ? (
                              <span className="badge badge-warn">Scoperto · 0 turni</span>
                            ) : (
                              <>
                                <div className="matrix-footer-primary mono tabular">
                                  {daySummary.uniqueEmployeeCount} pers. ·{' '}
                                  {formatHours(daySummary.totalHours)}
                                </div>
                                {daySummary.shiftCount !== daySummary.uniqueEmployeeCount ? (
                                  <div className="matrix-footer-sub mono tabular">
                                    {daySummary.shiftCount} turni
                                  </div>
                                ) : null}
                                <PeriodChipsRow day={daySummary} />
                              </>
                            )}

                            {absenceNote ? (
                              <div
                                className="matrix-footer-absence mono tabular"
                                title={formatAbsenceTitle(daySummary)}
                              >
                                {absenceNote}
                              </div>
                            ) : null}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Vista Mobile: Selettore giorno + Agenda giornaliera */}
          <div className="planner-mobile">
            <div className="day-strip" role="tablist" aria-label="Giorni della settimana">
              {weekDays.map((dayIso, idx) => {
                const active = dayIso === mobileDayIso;
                const dayNum = dayIso.slice(8, 10);
                const dayLabel = formatIsoDayShort(dayIso);
                const daySummary = coverage.byDate.get(dayIso);
                const shiftCount = daySummary?.shiftCount ?? 0;
                const isUncovered = daySummary?.isUncovered ?? true;
                const uniqueCount = daySummary?.uniqueEmployeeCount ?? 0;

                return (
                  <button
                    key={dayIso}
                    ref={(el) => {
                      dayTabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    tabIndex={idx === activeTabIndex ? 0 : -1}
                    aria-selected={active}
                    aria-label={`${dayLabel} ${dayNum}: ${
                      isUncovered
                        ? 'nessun turno, giornata scoperta'
                        : `${shiftCount} ${shiftCount === 1 ? 'turno' : 'turni'}, ${uniqueCount} persone`
                    }`}
                    className={`day-strip-btn ${active ? 'active' : ''}`}
                    onClick={() => setMobileDayIso(dayIso)}
                    onKeyDown={(e) => {
                      const nextIdx = resolveTabNavigationIndex(e.key, idx, weekDays.length);
                      if (nextIdx === null) {
                        return;
                      }
                      const nextDay = weekDays[nextIdx];
                      if (!nextDay) {
                        return;
                      }
                      e.preventDefault();
                      setMobileDayIso(nextDay);
                      dayTabRefs.current[nextIdx]?.focus();
                    }}
                  >
                    <span>{dayLabel}</span>
                    <span className="day-strip-num">{dayNum}</span>
                    <span
                      className={`day-strip-count mono tabular ${isUncovered ? 'warn' : ''}`}
                      aria-hidden="true"
                    >
                      {shiftCount}t
                    </span>
                  </button>
                );
              })}
            </div>

            {mobileDaySummary ? (
              <div className="mobile-day-summary" aria-live="polite">
                <div className="mobile-day-summary-header">
                  <span className="mobile-day-summary-title">
                    {formatIsoDayShort(mobileDayIso)} {formatIsoDateShort(mobileDayIso)}
                  </span>
                  {mobileDaySummary.isUncovered ? (
                    <Badge tone="warn">Scoperto · 0 turni</Badge>
                  ) : (
                    <span className="mobile-day-summary-metric mono tabular">
                      {mobileDaySummary.uniqueEmployeeCount} pers. ·{' '}
                      {formatHours(mobileDaySummary.totalHours)}
                      {mobileDaySummary.shiftCount !== mobileDaySummary.uniqueEmployeeCount
                        ? ` · ${mobileDaySummary.shiftCount} turni`
                        : ''}
                    </span>
                  )}
                </div>

                {mobileDayHasPeriods || mobileDayAbsence ? (
                  <div className="mobile-day-summary-meta">
                    <PeriodChipsRow day={mobileDaySummary} />
                    {mobileDayAbsence ? (
                      <span
                        className="matrix-footer-absence mono tabular"
                        title={formatAbsenceTitle(mobileDaySummary)}
                      >
                        {mobileDayAbsence}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="list-stack">
              {activeEmployees.map((emp) => {
                const dayShifts = getCellShifts(emp.id, mobileDayIso);
                const dayUnavail = getCellUnavailabilities(emp.id, mobileDayIso);
                const weekHours = computeEmployeeWeekHours(shifts, emp.id, weekMonday);

                return (
                  <div key={emp.id} className="item-card">
                    <div className="item-card-row">
                      <div>
                        <div style={{ fontWeight: 600 }}>{emp.fullName}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {emp.jobRole} ·{' '}
                          <span className="mono">
                            {formatHours(weekHours)} / {formatHours(emp.contractWeeklyHours)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openCreateModal(emp.id, mobileDayIso)}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>Turno</span>
                      </button>
                    </div>

                    {dayUnavail.map((u) => (
                      <div key={u.id} className="unavail-pill">
                        <strong style={{ textTransform: 'capitalize' }}>{u.kind}</strong>
                        {u.startTime && u.endTime
                          ? ` (${u.startTime}–${u.endTime})`
                          : ' (Giornata intera)'}
                      </div>
                    ))}

                    {dayShifts.length === 0 && dayUnavail.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Nessun turno assegnato in questa giornata.
                      </div>
                    ) : (
                      dayShifts.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className="shift-pill"
                          onClick={() => openEditModal(s)}
                        >
                          <span className="shift-pill-time">
                            {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)}
                          </span>
                          <span className="shift-pill-role">{s.roleLabel ?? 'Turno generico'}</span>
                        </button>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      <ShiftModal
        isOpen={shiftModalOpen}
        editingShift={editingShift}
        initialEmployeeId={modalEmpId}
        initialDateIso={modalDateIso}
        weekMonday={weekMonday}
        employees={profiles}
        roles={roles}
        shifts={shifts}
        approvedUnavailabilities={unavailabilities}
        busy={modalBusy}
        errorMessage={modalError}
        onClose={() => setShiftModalOpen(false)}
        onSubmit={(payload) => void handleSaveShift(payload)}
        onDelete={(id) => void handleDeleteShift(id)}
      />

      <Modal
        isOpen={copyConfirmOpen}
        title="Copia turni dalla settimana precedente"
        closeDisabled={copyBusy}
        onClose={() => {
          if (!copyBusy) setCopyConfirmOpen(false);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={copyBusy}
              onClick={() => setCopyConfirmOpen(false)}
            >
              Annulla
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={copyBusy || (copyPreview !== null && copyPreview.sourceCount === 0)}
              onClick={() => void handleCopyPreviousWeek()}
            >
              {copyBusy ? 'Copia in corso...' : 'Copia turni'}
            </button>
          </>
        }
      >
        <div className="form-stack">
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Duplica i turni della settimana{' '}
            <strong className="mono tabular" style={{ color: 'var(--text-primary)' }}>
              {formatIsoDateShort(addDaysIso(weekMonday, -7))} –{' '}
              {formatIsoDateShort(addDaysIso(weekMonday, -1))}
            </strong>{' '}
            verso{' '}
            <strong className="mono tabular" style={{ color: 'var(--text-primary)' }}>
              {formatIsoDateShort(weekMonday)} – {formatIsoDateShort(weekSunday)}
            </strong>{' '}
            ({copyDeptName}).
          </div>

          {copyPreviewLoading ? (
            <AlertBanner
              tone="info"
              message="Analisi turni della settimana precedente in corso..."
            />
          ) : copyPreviewError !== null ? (
            <AlertBanner
              tone="info"
              message="Anteprima non disponibile: puoi comunque eseguire la copia, i vincoli saranno verificati su PostgreSQL."
            />
          ) : copyPreview !== null && copyPreview.sourceCount === 0 ? (
            <AlertBanner
              tone="info"
              message={`Nessun turno trovato nella settimana precedente per ${copyDeptName}.`}
            />
          ) : copyPreview !== null ? (
            <div
              className={`alert alert-${
                copyPreview.skippedCount > 0
                  ? 'warn'
                  : copyPreview.overContractCount > 0
                    ? 'warn'
                    : 'ok'
              } shift-preview-box`}
              aria-live="polite"
            >
              <div className="shift-preview-body">
                <div className="shift-preview-header">
                  <span className="shift-preview-title-wrap">
                    {copyPreview.skippedCount > 0 || copyPreview.overContractCount > 0 ? (
                      <AlertTriangle size={14} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 size={14} aria-hidden="true" />
                    )}
                    <span>Anteprima pre-copia</span>
                  </span>
                  <span className="shift-preview-metrics mono tabular">
                    {copyPreview.sourceCount} trovati · {copyPreview.copyableCount} da copiare
                    {copyPreview.skippedCount > 0 ? ` · ${copyPreview.skippedCount} conflitti` : ''}
                    {copyPreview.overContractCount > 0
                      ? ` · ${copyPreview.overContractCount} extra`
                      : ''}
                  </span>
                </div>

                {copyPreview.skippedItems.length > 0 ? (
                  <ul className="shift-preview-list">
                    {copyPreview.skippedItems.slice(0, 5).map((item, idx) => (
                      <li key={`${item.employeeId}-${item.startsAt}-${idx}`}>
                        <strong>{item.employeeName}</strong>{' '}
                        <span className="mono tabular">
                          {formatIsoDateShort(formatRomeDateKey(item.startsAt))}{' '}
                          {formatRomeTime(item.startsAt)}
                        </span>
                        : {item.reason}
                      </li>
                    ))}
                    {copyPreview.skippedItems.length > 5 ? (
                      <li style={{ color: 'var(--text-secondary)' }}>
                        Altri {copyPreview.skippedItems.length - 5} conflitti previsti (verifica
                        finale su PostgreSQL).
                      </li>
                    ) : null}
                  </ul>
                ) : (
                  <div className="shift-preview-ok-note">
                    {copyPreview.overContractCount > 0
                      ? 'Nessun conflitto bloccante previsto; alcuni turni portano oltre le ore contrattuali.'
                      : 'Tutti i turni risultano copiabili senza conflitti rispetto ai dati caricati.'}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        isOpen={copyReport !== null}
        title="Riepilogo copia settimana"
        onClose={() => setCopyReport(null)}
        footer={
          <button type="button" className="btn btn-primary" onClick={() => setCopyReport(null)}>
            Chiudi
          </button>
        }
      >
        {copyReport ? (
          <div className="form-stack">
            <AlertBanner
              tone={copyReport.skippedCount > 0 ? 'warn' : 'ok'}
              message={`Turni copiati: ${copyReport.copiedCount}. Turni saltati per vincoli DB: ${copyReport.skippedCount}.`}
            />
            {copyReport.skipped.length > 0 ? (
              <div className="list-stack">
                {copyReport.skipped.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: 10,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-elevated)',
                      fontSize: 12,
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>
                      {item.employeeName} ·{' '}
                      <span className="mono tabular">
                        {formatIsoDateShort(formatRomeDateKey(item.startsAt))}{' '}
                        {formatRomeTime(item.startsAt)}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                      {normalizeCopySkipReason(item.reason)}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
