import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { resolveTabNavigationIndex } from '../lib/a11y';
import {
  addDaysIso,
  formatIsoDateShort,
  formatIsoDayShort,
  formatRomeDateKey,
  formatRomeTime,
  getIsoWeekMonday,
  getWeekDays,
} from '../lib/dates';
import { listShiftsForWeek } from '../services/shifts';
import { listDepartments, listTeamDirectory } from '../services/team';
import type { Department, Shift, TeamMember } from '../types/domain';
import { AlertBanner, Badge, EmptyState, LoadingSkeleton } from '../components/ui';

export function EmployeeTeamScheduleView({
  currentUserId,
  currentDepartmentId = null,
  refreshToken,
}: {
  currentUserId: string;
  currentDepartmentId?: string | null;
  refreshToken: number;
}) {
  const todayIso = formatRomeDateKey(new Date());
  const [weekMonday, setWeekMonday] = useState(() => getIsoWeekMonday(todayIso));
  const [mobileDayIso, setMobileDayIso] = useState(todayIso);
  const [selectedDeptId, setSelectedDeptId] = useState<string>('all');

  const [members, setMembers] = useState<readonly TeamMember[]>([]);
  const [departments, setDepartments] = useState<readonly Department[]>([]);
  const [shifts, setShifts] = useState<readonly Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);
  const dayTabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const weekDays = getWeekDays(weekMonday);
  const weekSunday = weekDays[6] ?? addDaysIso(weekMonday, 6);
  const selectedDayIndex = weekDays.indexOf(mobileDayIso);
  const activeTabIndex = selectedDayIndex >= 0 ? selectedDayIndex : 0;

  useEffect(() => {
    if (mobileDayIso < weekMonday || mobileDayIso > weekSunday) {
      setMobileDayIso(weekMonday);
    }
  }, [weekMonday, weekSunday, mobileDayIso]);

  const loadData = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);

    const [dirRes, deptRes, shiftRes] = await Promise.all([
      listTeamDirectory(controller.signal),
      listDepartments(controller.signal),
      listShiftsForWeek(weekMonday, controller.signal),
    ]);

    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    const firstFailure = [dirRes, deptRes, shiftRes].find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      if (firstFailure.error.code !== 'ABORTED') {
        setErrorMsg(firstFailure.error.message);
      }
      setLoading(false);
      return;
    }

    if (dirRes.ok) setMembers(dirRes.value);
    if (deptRes.ok) setDepartments(deptRes.value);
    if (shiftRes.ok) setShifts(shiftRes.value);
    setLoading(false);
  }, [weekMonday]);

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, [loadData, refreshToken]);

  const visibleMembers = members
    .filter((m) => m.isActive && (selectedDeptId === 'all' || m.departmentId === selectedDeptId))
    .sort((a, b) => {
      if (a.id === currentUserId) return -1;
      if (b.id === currentUserId) return 1;
      return a.fullName.localeCompare(b.fullName);
    });

  const deptMap = new Map(departments.map((d) => [d.id, d.name]));
  const hasOwnDepartment =
    currentDepartmentId !== null && departments.some((d) => d.id === currentDepartmentId);

  const getCellShifts = (employeeId: string, dayIso: string) =>
    shifts.filter((s) => s.employeeId === employeeId && formatRomeDateKey(s.startsAt) === dayIso);

  const dayMetaByIso = new Map<
    string,
    { readonly shiftCount: number; readonly memberCount: number; readonly hasSelfShift: boolean }
  >();
  for (const dayIso of weekDays) {
    let shiftCount = 0;
    let memberCount = 0;
    let hasSelfShift = false;
    for (const member of visibleMembers) {
      const cellShifts = getCellShifts(member.id, dayIso);
      if (cellShifts.length > 0) {
        memberCount += 1;
        shiftCount += cellShifts.length;
        if (member.id === currentUserId) {
          hasSelfShift = true;
        }
      }
    }
    dayMetaByIso.set(dayIso, { shiftCount, memberCount, hasSelfShift });
  }

  const mobileDayMeta = dayMetaByIso.get(mobileDayIso) ?? {
    shiftCount: 0,
    memberCount: 0,
    hasSelfShift: false,
  };
  const membersOnMobileDay = visibleMembers.filter(
    (member) => getCellShifts(member.id, mobileDayIso).length > 0,
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Pianificazione team</h1>
          <p className="page-subtitle tabular">
            Sola lettura · Settimana {formatIsoDateShort(weekMonday)} – {formatIsoDateShort(weekSunday)}
          </p>
        </div>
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
              setWeekMonday(getIsoWeekMonday(todayIso));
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
          {hasOwnDepartment && currentDepartmentId ? (
            <button
              type="button"
              className={`btn btn-sm ${selectedDeptId === currentDepartmentId ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() =>
                setSelectedDeptId((curr) =>
                  curr === currentDepartmentId ? 'all' : currentDepartmentId,
                )
              }
            >
              {selectedDeptId === currentDepartmentId ? 'Tutti i reparti' : 'Il mio reparto'}
            </button>
          ) : null}
          <label className="sr-only" htmlFor="team-dept-filter">
            Filtra per reparto
          </label>
          <select
            id="team-dept-filter"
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

      {errorMsg ? <AlertBanner tone="danger" message={errorMsg} /> : null}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : visibleMembers.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="Nessun collaboratore in questo reparto"
            description="Seleziona un altro reparto per consultare la copertura."
          />
        </div>
      ) : (
        <>
          <div className="planner-desktop">
            <div className="matrix-scroll">
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th className="matrix-col-employee">Collaboratore</th>
                    {weekDays.map((dayIso) => (
                      <th key={dayIso}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: dayIso === todayIso ? 'var(--accent)' : undefined }}>
                            {formatIsoDayShort(dayIso)}
                          </span>
                          <span className="tabular">{formatIsoDateShort(dayIso)}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleMembers.map((member) => {
                    const isSelf = member.id === currentUserId;
                    const deptName = member.departmentId ? deptMap.get(member.departmentId) : null;

                    return (
                      <tr key={member.id}>
                        <td className="matrix-col-employee">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontWeight: 600 }}>{member.fullName}</span>
                            {isSelf ? <Badge tone="accent">Tu</Badge> : null}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {member.jobRole}
                            {deptName ? ` · ${deptName}` : ''}
                          </div>
                        </td>
                        {weekDays.map((dayIso) => {
                          const cellShifts = getCellShifts(member.id, dayIso);
                          return (
                            <td
                              key={dayIso}
                              className={`matrix-day-cell ${dayIso === todayIso ? 'today-col' : ''}`}
                            >
                              <div className="cell-stack">
                                {cellShifts.map((s) => (
                                  <div key={s.id} className="shift-pill readonly">
                                    <span className="shift-pill-time">
                                      {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)}
                                    </span>
                                    <span className="shift-pill-role">
                                      {s.roleLabel ?? 'Generico'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="planner-mobile">
            <div className="day-strip" role="tablist" aria-label="Giorni della settimana">
              {weekDays.map((dayIso, idx) => {
                const active = dayIso === mobileDayIso;
                const meta = dayMetaByIso.get(dayIso) ?? {
                  shiftCount: 0,
                  memberCount: 0,
                  hasSelfShift: false,
                };
                const tabLabel =
                  `${formatIsoDayShort(dayIso)} ${dayIso.slice(8, 10)}: ${meta.shiftCount} turni` +
                  (meta.hasSelfShift ? ', incluso il tuo turno' : '');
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
                    aria-label={tabLabel}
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
                    <span>{formatIsoDayShort(dayIso)}</span>
                    <span className="day-strip-num">{dayIso.slice(8, 10)}</span>
                    <span
                      className={`day-strip-count mono tabular ${
                        meta.hasSelfShift ? 'is-self' : meta.shiftCount === 0 ? 'warn' : ''
                      }`}
                      aria-hidden="true"
                    >
                      {meta.shiftCount}t
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mobile-day-summary" aria-live="polite">
              <div className="mobile-day-summary-header">
                <span className="mobile-day-summary-title">
                  {formatIsoDayShort(mobileDayIso)} {formatIsoDateShort(mobileDayIso)}
                </span>
                <span className="mobile-day-summary-metric mono tabular">
                  {mobileDayMeta.shiftCount === 0
                    ? 'Nessun turno'
                    : `${mobileDayMeta.memberCount} pers. · ${mobileDayMeta.shiftCount} turni`}
                </span>
              </div>
              {mobileDayMeta.hasSelfShift ? (
                <div className="mobile-day-summary-meta">
                  <Badge tone="accent">In turno</Badge>
                </div>
              ) : null}
            </div>

            {membersOnMobileDay.length === 0 ? (
              <div className="panel">
                <EmptyState
                  title="Nessun turno in questa giornata"
                  description="Non risultano turni pianificati per i collaboratori selezionati."
                />
              </div>
            ) : (
              <div className="list-stack">
                {membersOnMobileDay.map((member) => {
                  const dayShifts = getCellShifts(member.id, mobileDayIso);
                  return (
                    <div key={member.id} className="item-card">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong>{member.fullName}</strong>
                        {member.id === currentUserId ? <Badge tone="accent">Tu</Badge> : null}
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {member.jobRole}
                        </span>
                      </div>
                      {dayShifts.map((s) => (
                        <div key={s.id} className="shift-pill readonly">
                          <span className="shift-pill-time">
                            {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)}
                          </span>
                          <span className="shift-pill-role">{s.roleLabel ?? 'Generico'}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
