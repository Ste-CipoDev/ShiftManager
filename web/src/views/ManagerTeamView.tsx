import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Plus,
  RotateCcw,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import {
  createDepartment,
  createOperationalRole,
  deactivateEmployee,
  deleteDepartment,
  deleteOperationalRole,
  listAllProfilesForManager,
  listDepartments,
  listOperationalRoles,
  updateProfileByManager,
} from '../services/team';
import {
  NO_DEPARTMENT_FILTER,
  buildDeleteDepartmentMessage,
  buildDeleteRoleMessage,
  computeTeamSummary,
  filterActiveProfiles,
  getDepartmentUsage,
  getOperationalRoleUsage,
  validateCatalogEntryName,
  type DeleteCatalogTarget,
} from '../lib/teamManagement';
import type { AppRole, Department, OperationalRole, Profile } from '../types/domain';
import {
  AlertBanner,
  Badge,
  ConfirmDialog,
  EmptyState,
  LoadingSkeleton,
  Modal,
} from '../components/ui';

export function ManagerTeamView({
  currentUserId,
  refreshToken,
  onMutated,
}: {
  currentUserId: string;
  refreshToken: number;
  onMutated: () => void;
}) {
  const [profiles, setProfiles] = useState<readonly Profile[]>([]);
  const [departments, setDepartments] = useState<readonly Department[]>([]);
  const [roles, setRoles] = useState<readonly OperationalRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  // Filtri collaboratori attivi
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  // Modale modifica profilo
  const [editing, setEditing] = useState<Profile | null>(null);
  const [fullName, setFullName] = useState('');
  const [appRole, setAppRole] = useState<AppRole>('employee');
  const [jobRole, setJobRole] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [contractHours, setContractHours] = useState('40');
  const [maxHours, setMaxHours] = useState('48');
  const [minRest, setMinRest] = useState('11');
  const [isActive, setIsActive] = useState(true);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Disattivazione atomica
  const [deactivateTarget, setDeactivateTarget] = useState<Profile | null>(null);
  const [deactivateBusy, setDeactivateBusy] = useState(false);

  // Cataloghi reparti e ruoli
  const [newDeptName, setNewDeptName] = useState('');
  const [deptFormError, setDeptFormError] = useState<string | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDeptId, setNewRoleDeptId] = useState('');
  const [roleFormError, setRoleFormError] = useState<string | null>(null);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [deleteCatalogTarget, setDeleteCatalogTarget] = useState<DeleteCatalogTarget | null>(null);

  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);

    const [profRes, deptRes, roleRes] = await Promise.all([
      listAllProfilesForManager(controller.signal),
      listDepartments(controller.signal),
      listOperationalRoles(controller.signal),
    ]);

    if (!mountedRef.current || controller.signal.aborted) {
      return;
    }

    const firstFailure = [profRes, deptRes, roleRes].find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      if (firstFailure.error.code !== 'ABORTED') {
        setErrorMsg(firstFailure.error.message);
      }
      setLoading(false);
      return;
    }

    if (profRes.ok) setProfiles(profRes.value);
    if (deptRes.ok) setDepartments(deptRes.value);
    if (roleRes.ok) setRoles(roleRes.value);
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

  const deptMap = new Map(departments.map((d) => [d.id, d.name]));

  const openEditProfile = (p: Profile, forceActive = false) => {
    setEditing(p);
    setFullName(p.fullName);
    setAppRole(p.appRole);
    setJobRole(p.jobRole);
    setDepartmentId(p.departmentId ?? '');
    setContractHours(String(p.contractWeeklyHours));
    setMaxHours(String(p.maxWeeklyHours));
    setMinRest(String(p.minRestHours));
    setIsActive(forceActive ? true : p.isActive);
    setEditError(null);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError(null);

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setEditError('Inserisci un nome completo di almeno 2 caratteri.');
      return;
    }

    const trimmedJobRole = jobRole.trim();
    if (trimmedJobRole.length === 1) {
      setEditError(
        'La mansione principale deve avere almeno 2 caratteri oppure essere lasciata vuota.',
      );
      return;
    }

    const contractNum = Number(contractHours);
    const maxNum = Number(maxHours);
    const restNum = Number(minRest);
    if (
      !Number.isFinite(contractNum) ||
      !Number.isFinite(maxNum) ||
      !Number.isFinite(restNum) ||
      contractNum <= 0 ||
      contractNum > maxNum ||
      maxNum > 48 ||
      restNum < 11 ||
      restNum > 24
    ) {
      setEditError(
        'Verifica le soglie: contratto <= max (<= 48h), riposo minimo tra 11h e 24h.',
      );
      return;
    }

    setEditBusy(true);
    const res = await updateProfileByManager(editing.id, {
      fullName: trimmedName,
      appRole,
      jobRole: trimmedJobRole || 'Operatore',
      departmentId: departmentId || null,
      contractWeeklyHours: contractNum,
      maxWeeklyHours: maxNum,
      minRestHours: restNum,
      isActive,
    });
    setEditBusy(false);

    if (!res.ok) {
      setEditError(res.error.message);
      return;
    }

    setEditing(null);
    setFeedback({ tone: 'ok', text: `Profilo di ${res.value.fullName} aggiornato.` });
    void loadData();
    onMutated();
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setDeactivateBusy(true);
    const res = await deactivateEmployee(deactivateTarget.id);
    setDeactivateBusy(false);
    setDeactivateTarget(null);

    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }

    setFeedback({
      tone: 'ok',
      text: `${deactivateTarget.fullName} disattivato. Rimossi ${res.value.removedFutureShifts} turni futuri, annullati ${res.value.cancelledSwaps} cambi turno e chiuse ${res.value.rejectedUnavailabilities} assenze pendenti.`,
    });
    void loadData();
    onMutated();
  };

  const handleAddDepartment = async (e: FormEvent) => {
    e.preventDefault();
    setDeptFormError(null);

    const validation = validateCatalogEntryName(newDeptName, departments, 'reparto');
    if (!validation.ok) {
      setDeptFormError(validation.message);
      return;
    }

    setCatalogBusy(true);
    const res = await createDepartment(validation.trimmedName);
    setCatalogBusy(false);

    if (!res.ok) {
      setDeptFormError(res.error.message);
      return;
    }

    setNewDeptName('');
    setFeedback({ tone: 'ok', text: `Reparto "${res.value.name}" aggiunto.` });
    void loadData();
  };

  const handleAddRole = async (e: FormEvent) => {
    e.preventDefault();
    setRoleFormError(null);

    const validation = validateCatalogEntryName(newRoleName, roles, 'ruolo operativo');
    if (!validation.ok) {
      setRoleFormError(validation.message);
      return;
    }

    setCatalogBusy(true);
    const res = await createOperationalRole(validation.trimmedName, newRoleDeptId || null);
    setCatalogBusy(false);

    if (!res.ok) {
      setRoleFormError(res.error.message);
      return;
    }

    setNewRoleName('');
    setFeedback({ tone: 'ok', text: `Ruolo operativo "${res.value.name}" aggiunto.` });
    void loadData();
  };

  const handleConfirmDeleteCatalog = async () => {
    if (!deleteCatalogTarget) return;
    const target = deleteCatalogTarget;

    setCatalogBusy(true);
    const res =
      target.kind === 'department'
        ? await deleteDepartment(target.item.id)
        : await deleteOperationalRole(target.item.id);
    setCatalogBusy(false);
    setDeleteCatalogTarget(null);

    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }

    if (target.kind === 'department') {
      if (departmentFilter === target.item.id) {
        setDepartmentFilter('');
      }
      if (newRoleDeptId === target.item.id) {
        setNewRoleDeptId('');
      }
      setFeedback({ tone: 'ok', text: `Reparto "${target.item.name}" eliminato.` });
    } else {
      setFeedback({ tone: 'ok', text: `Ruolo operativo "${target.item.name}" eliminato.` });
    }

    void loadData();
  };

  const resetActiveFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('');
  };

  const summary = computeTeamSummary(profiles);
  const inactiveProfiles = profiles.filter((p) => !p.isActive);
  const activeProfiles = profiles.filter((p) => p.isActive);
  const hasActiveFilters = searchQuery.trim() !== '' || departmentFilter !== '';
  const filteredActiveProfiles = filterActiveProfiles(profiles, {
    searchQuery,
    departmentFilter,
  });

  const deleteCatalogDialogTitle =
    deleteCatalogTarget?.kind === 'department' ? 'Elimina reparto' : 'Elimina ruolo operativo';
  const deleteCatalogConfirmLabel =
    deleteCatalogTarget?.kind === 'department' ? 'Elimina reparto' : 'Elimina ruolo';
  const deleteCatalogDialogMessage = deleteCatalogTarget
    ? deleteCatalogTarget.kind === 'department'
      ? buildDeleteDepartmentMessage(
          deleteCatalogTarget.item.name,
          getDepartmentUsage(deleteCatalogTarget.item.id, profiles, roles),
        )
      : buildDeleteRoleMessage(
          deleteCatalogTarget.item.name,
          getOperationalRoleUsage(deleteCatalogTarget.item.name, profiles),
        )
    : '';

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Team e organizzazione</h1>
          <p className="page-subtitle">
            Attivazione account, soglie contrattuali, reparti e catalogo ruoli operativi.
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
        <div className="list-stack">
          <div className="planner-summary-strip" aria-label="Riepilogo team">
            <div className="planner-summary-main">
              <span className="planner-summary-item">
                <Users size={14} aria-hidden="true" />
                <span className="mono tabular">{summary.activeCount} attivi</span>
                <span aria-hidden="true">·</span>
                <span className="mono tabular">{summary.inactiveCount} non attivi</span>
              </span>
              <span className="planner-summary-item">
                <Shield size={14} aria-hidden="true" />
                <span className="mono tabular">{summary.managerCount} manager</span>
              </span>
            </div>
            {summary.activeWithoutDepartmentCount > 0 ? (
              <div className="planner-summary-flags">
                <Badge tone="warn">
                  <AlertTriangle size={12} aria-hidden="true" />
                  <span className="mono tabular">
                    {summary.activeWithoutDepartmentCount} senza reparto
                  </span>
                </Badge>
              </div>
            ) : null}
          </div>

          {inactiveProfiles.length > 0 ? (
            <section className="panel">
              <div className="panel-header">
                <h2 className="section-title">
                  Account in attesa / disattivati ({inactiveProfiles.length})
                </h2>
              </div>
              <div className="panel-body">
                <div className="list-stack">
                  {inactiveProfiles.map((p) => (
                    <div key={p.id} className="item-card">
                      <div className="item-card-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                            <strong>{p.fullName}</strong>
                            <Badge tone="warn">Non attivo</Badge>
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--text-secondary)',
                              marginTop: 2,
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {p.email}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              gap: 8,
                              fontSize: 12,
                              color: 'var(--text-secondary)',
                              marginTop: 4,
                            }}
                          >
                            <span>Mansione: {p.jobRole}</span>
                            <span aria-hidden="true">·</span>
                            {p.departmentId ? (
                              <span>Reparto: {deptMap.get(p.departmentId) ?? '—'}</span>
                            ) : (
                              <Badge tone="warn">Senza reparto</Badge>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openEditProfile(p, true)}
                        >
                          <UserCheck size={14} aria-hidden="true" />
                          <span>Configura e attiva</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          <section className="panel">
            <div className="panel-header">
              <h2 className="section-title">
                Collaboratori attivi (
                {hasActiveFilters
                  ? `${filteredActiveProfiles.length} su ${activeProfiles.length}`
                  : activeProfiles.length}
                )
              </h2>
            </div>

            {activeProfiles.length > 0 ? (
              <div className="team-filters">
                <input
                  type="search"
                  className="input team-filter-search"
                  aria-label="Cerca collaboratore per nome, email o mansione"
                  placeholder="Cerca per nome, email o mansione..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <select
                  className="select team-filter-dept"
                  aria-label="Filtra collaboratori per reparto"
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                >
                  <option value="">Tutti i reparti</option>
                  <option value={NO_DEPARTMENT_FILTER}>Senza reparto</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={resetActiveFilters}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Reimposta</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {activeProfiles.length === 0 ? (
              <div className="panel-body">
                <EmptyState
                  title="Nessun collaboratore attivo"
                  description="Attiva almeno un account dalla sezione superiore."
                />
              </div>
            ) : filteredActiveProfiles.length === 0 ? (
              <div className="panel-body">
                <EmptyState
                  title="Nessun collaboratore trovato"
                  description="Nessun collaboratore attivo corrisponde ai criteri di ricerca selezionati."
                  action={
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={resetActiveFilters}
                    >
                      Reimposta filtri
                    </button>
                  }
                />
              </div>
            ) : (
              <>
                <div className="team-desktop">
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Nome</th>
                          <th>Reparto</th>
                          <th>Ruolo</th>
                          <th className="text-right">Contratto</th>
                          <th className="text-right">Tetto max</th>
                          <th className="text-right">Riposo</th>
                          <th className="text-right">Azioni</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredActiveProfiles.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{p.fullName}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                {p.email}
                              </div>
                            </td>
                            <td>{p.departmentId ? deptMap.get(p.departmentId) ?? '—' : '—'}</td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span>{p.jobRole}</span>
                                {p.appRole === 'manager' ? (
                                  <Badge tone="accent">Manager</Badge>
                                ) : null}
                              </div>
                            </td>
                            <td className="text-right mono">{p.contractWeeklyHours}h</td>
                            <td className="text-right mono">{p.maxWeeklyHours}h</td>
                            <td className="text-right mono">{p.minRestHours}h</td>
                            <td className="text-right">
                              <div style={{ display: 'inline-flex', gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openEditProfile(p)}
                                >
                                  Modifica
                                </button>
                                {p.id !== currentUserId ? (
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    onClick={() => setDeactivateTarget(p)}
                                  >
                                    <UserX size={13} aria-hidden="true" />
                                    <span>Disattiva</span>
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="team-mobile panel-body">
                  <div className="list-stack">
                    {filteredActiveProfiles.map((p) => (
                      <div key={p.id} className="item-card">
                        <div className="item-card-row">
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                gap: 6,
                              }}
                            >
                              <strong>{p.fullName}</strong>
                              {p.appRole === 'manager' ? (
                                <Badge tone="accent">Manager</Badge>
                              ) : null}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: 'var(--text-muted)',
                                marginTop: 2,
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {p.email}
                            </div>
                          </div>
                          {p.departmentId ? (
                            <Badge tone="neutral">{deptMap.get(p.departmentId) ?? '—'}</Badge>
                          ) : (
                            <Badge tone="warn">Senza reparto</Badge>
                          )}
                        </div>

                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                          Mansione: <span style={{ color: 'var(--text-primary)' }}>{p.jobRole}</span>
                        </div>

                        <div className="team-mobile-metrics">
                          <div>
                            <span className="team-mobile-metric-label">Contratto</span>
                            <span className="mono tabular">{p.contractWeeklyHours}h</span>
                          </div>
                          <div>
                            <span className="team-mobile-metric-label">Max</span>
                            <span className="mono tabular">{p.maxWeeklyHours}h</span>
                          </div>
                          <div>
                            <span className="team-mobile-metric-label">Riposo</span>
                            <span className="mono tabular">{p.minRestHours}h</span>
                          </div>
                        </div>

                        <div className="item-card-row" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditProfile(p)}
                          >
                            Modifica
                          </button>
                          {p.id !== currentUserId ? (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => setDeactivateTarget(p)}
                            >
                              <UserX size={13} aria-hidden="true" />
                              <span>Disattiva</span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </section>

          <div className="form-grid-2">
            <section className="panel">
              <div className="panel-header">
                <h2 className="section-title">Reparti ({departments.length})</h2>
              </div>
              <div className="panel-body form-stack">
                <form onSubmit={(e) => void handleAddDepartment(e)} className="form-stack">
                  <div style={{ display: 'flex', gap: 8 }}>
                    <label className="sr-only" htmlFor="new-dept-name">
                      Nome reparto
                    </label>
                    <input
                      id="new-dept-name"
                      type="text"
                      className="input"
                      value={newDeptName}
                      onChange={(e) => {
                        setNewDeptName(e.target.value);
                        if (deptFormError) setDeptFormError(null);
                      }}
                      placeholder="Nuovo reparto..."
                      disabled={catalogBusy}
                      aria-invalid={deptFormError !== null}
                      aria-describedby={deptFormError ? 'dept-form-error' : undefined}
                    />
                    <button type="submit" className="btn btn-secondary" disabled={catalogBusy}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Aggiungi</span>
                    </button>
                  </div>
                  {deptFormError ? (
                    <p id="dept-form-error" className="field-error" role="alert">
                      {deptFormError}
                    </p>
                  ) : null}
                </form>

                <div className="list-stack">
                  {departments.map((d) => {
                    const usage = getDepartmentUsage(d.id, profiles, roles);
                    return (
                      <div key={d.id} className="catalog-row">
                        <span className="catalog-row-name">{d.name}</span>
                        <div className="catalog-row-actions">
                          <span className="badge badge-neutral mono tabular">
                            {usage.totalProfileCount} collab.
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setDeleteCatalogTarget({ kind: 'department', item: d })}
                            disabled={catalogBusy}
                            aria-label={`Elimina reparto ${d.name}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2 className="section-title">Ruoli operativi ({roles.length})</h2>
              </div>
              <div className="panel-body form-stack">
                <form onSubmit={(e) => void handleAddRole(e)} className="form-stack">
                  <div style={{ display: 'flex', gap: 8 }}>
                    <label className="sr-only" htmlFor="new-role-name">
                      Nome ruolo operativo
                    </label>
                    <input
                      id="new-role-name"
                      type="text"
                      className="input"
                      value={newRoleName}
                      onChange={(e) => {
                        setNewRoleName(e.target.value);
                        if (roleFormError) setRoleFormError(null);
                      }}
                      placeholder="Nuovo ruolo (es. Bar)..."
                      disabled={catalogBusy}
                      aria-invalid={roleFormError !== null}
                      aria-describedby={roleFormError ? 'role-form-error' : undefined}
                    />
                    <button type="submit" className="btn btn-secondary" disabled={catalogBusy}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Aggiungi</span>
                    </button>
                  </div>
                  <select
                    aria-label="Reparto predefinito del ruolo"
                    className="select"
                    value={newRoleDeptId}
                    onChange={(e) => {
                      setNewRoleDeptId(e.target.value);
                      if (roleFormError) setRoleFormError(null);
                    }}
                    disabled={catalogBusy}
                  >
                    <option value="">Reparto opzionale (trasversale)</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  {roleFormError ? (
                    <p id="role-form-error" className="field-error" role="alert">
                      {roleFormError}
                    </p>
                  ) : null}
                </form>

                <div className="list-stack">
                  {roles.map((r) => {
                    const usage = getOperationalRoleUsage(r.name, profiles);
                    return (
                      <div key={r.id} className="catalog-row">
                        <div className="catalog-row-name">
                          <span>{r.name}</span>
                          {r.departmentId ? (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>
                              ({deptMap.get(r.departmentId) ?? ''})
                            </span>
                          ) : null}
                        </div>
                        <div className="catalog-row-actions">
                          <span className="badge badge-neutral mono tabular">
                            {usage.totalProfileCount} collab.
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setDeleteCatalogTarget({ kind: 'role', item: r })}
                            disabled={catalogBusy}
                            aria-label={`Elimina ruolo ${r.name}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      <Modal
        isOpen={editing !== null}
        title={editing ? `Scheda: ${editing.fullName}` : 'Scheda collaboratore'}
        closeDisabled={editBusy}
        onClose={() => {
          if (!editBusy) setEditing(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                if (!editBusy) setEditing(null);
              }}
              disabled={editBusy}
            >
              Annulla
            </button>
            <button type="submit" form="edit-profile-form" className="btn btn-primary" disabled={editBusy}>
              {editBusy ? 'Salvataggio...' : 'Salva scheda'}
            </button>
          </>
        }
      >
        <form id="edit-profile-form" className="form-stack" onSubmit={(e) => void handleSaveProfile(e)}>
          {editError ? <AlertBanner tone="danger" message={editError} /> : null}

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="prof-name">
                Nome completo
              </label>
              <input
                id="prof-name"
                className="input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="prof-app-role">
                Ruolo di sistema
              </label>
              <select
                id="prof-app-role"
                className="select"
                value={appRole}
                onChange={(e) => setAppRole(e.target.value === 'manager' ? 'manager' : 'employee')}
                disabled={editing?.id === currentUserId}
              >
                <option value="employee">Dipendente</option>
                <option value="manager">Manager</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="prof-dept">
                Reparto
              </label>
              <select
                id="prof-dept"
                className="select"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                <option value="">Nessun reparto</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="prof-job-role">
                Mansione principale
              </label>
              <input
                id="prof-job-role"
                className="input"
                value={jobRole}
                onChange={(e) => setJobRole(e.target.value)}
                list="operational-roles-datalist"
                required
              />
              <datalist id="operational-roles-datalist">
                {roles.map((r) => (
                  <option key={r.id} value={r.name} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="prof-contract">
                Ore contrattuali / settimana
              </label>
              <input
                id="prof-contract"
                type="number"
                step="0.5"
                min="1"
                max="48"
                className="input mono"
                value={contractHours}
                onChange={(e) => setContractHours(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="prof-max">
                Tetto massimo DB (fino a 48h)
              </label>
              <input
                id="prof-max"
                type="number"
                step="0.5"
                min="1"
                max="48"
                className="input mono"
                value={maxHours}
                onChange={(e) => setMaxHours(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="prof-rest">
                Riposo minimo (min 11h)
              </label>
              <input
                id="prof-rest"
                type="number"
                step="0.5"
                min="11"
                max="24"
                className="input mono"
                value={minRest}
                onChange={(e) => setMinRest(e.target.value)}
                required
              />
            </div>

            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 38 }}>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  disabled={editing?.id === currentUserId}
                />
                <span>Account attivo</span>
              </label>
            </div>
          </div>

          {editing?.id === currentUserId ? (
            <p className="field-hint" style={{ margin: 0 }}>
              Per sicurezza non è possibile modificare il proprio ruolo di sistema o disattivare il
              proprio account da questa scheda.
            </p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={deactivateTarget !== null}
        title="Disattiva collaboratore"
        message={
          deactivateTarget
            ? `Disattivare ${deactivateTarget.fullName}? Lo storico dei turni passati verrà conservato, mentre tutti i suoi turni futuri saranno eliminati e le richieste aperte saranno annullate.`
            : ''
        }
        confirmLabel="Disattiva collaboratore"
        danger
        busy={deactivateBusy}
        onCancel={() => {
          if (!deactivateBusy) setDeactivateTarget(null);
        }}
        onConfirm={() => void handleConfirmDeactivate()}
      />

      <ConfirmDialog
        isOpen={deleteCatalogTarget !== null}
        title={deleteCatalogDialogTitle}
        message={deleteCatalogDialogMessage}
        confirmLabel={deleteCatalogConfirmLabel}
        danger
        busy={catalogBusy}
        onCancel={() => {
          if (!catalogBusy) setDeleteCatalogTarget(null);
        }}
        onConfirm={() => void handleConfirmDeleteCatalog()}
      />
    </>
  );
}
