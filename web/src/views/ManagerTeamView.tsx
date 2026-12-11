import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2, UserCheck, UserX } from 'lucide-react';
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
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDeptId, setNewRoleDeptId] = useState('');
  const [catalogBusy, setCatalogBusy] = useState(false);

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
      fullName,
      appRole,
      jobRole: jobRole.trim() || 'Operatore',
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
    if (newDeptName.trim().length < 2) return;
    setCatalogBusy(true);
    const res = await createDepartment(newDeptName);
    setCatalogBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    setNewDeptName('');
    void loadData();
  };

  const handleDeleteDepartment = async (id: string) => {
    setCatalogBusy(true);
    const res = await deleteDepartment(id);
    setCatalogBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    void loadData();
  };

  const handleAddRole = async (e: FormEvent) => {
    e.preventDefault();
    if (newRoleName.trim().length < 2) return;
    setCatalogBusy(true);
    const res = await createOperationalRole(newRoleName, newRoleDeptId || null);
    setCatalogBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    setNewRoleName('');
    void loadData();
  };

  const handleDeleteRole = async (id: string) => {
    setCatalogBusy(true);
    const res = await deleteOperationalRole(id);
    setCatalogBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error.message });
      return;
    }
    void loadData();
  };

  const inactiveProfiles = profiles.filter((p) => !p.isActive);
  const activeProfiles = profiles.filter((p) => p.isActive);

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
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong>{p.fullName}</strong>
                            <Badge tone="warn">Non attivo</Badge>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {p.email}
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
              <h2 className="section-title">Collaboratori attivi ({activeProfiles.length})</h2>
            </div>
            {activeProfiles.length === 0 ? (
              <div className="panel-body">
                <EmptyState
                  title="Nessun collaboratore attivo"
                  description="Attiva almeno un account dalla sezione superiore."
                />
              </div>
            ) : (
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
                    {activeProfiles.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{p.fullName}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.email}</div>
                        </td>
                        <td>{p.departmentId ? deptMap.get(p.departmentId) ?? '—' : '—'}</td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{p.jobRole}</span>
                            {p.appRole === 'manager' ? <Badge tone="accent">Manager</Badge> : null}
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
            )}
          </section>

          <div className="form-grid-2">
            <section className="panel">
              <div className="panel-header">
                <h2 className="section-title">Reparti ({departments.length})</h2>
              </div>
              <div className="panel-body form-stack">
                <form onSubmit={handleAddDepartment} style={{ display: 'flex', gap: 8 }}>
                  <label className="sr-only" htmlFor="new-dept-name">
                    Nome reparto
                  </label>
                  <input
                    id="new-dept-name"
                    type="text"
                    className="input"
                    value={newDeptName}
                    onChange={(e) => setNewDeptName(e.target.value)}
                    placeholder="Nuovo reparto..."
                    disabled={catalogBusy}
                  />
                  <button type="submit" className="btn btn-secondary" disabled={catalogBusy}>
                    <Plus size={14} aria-hidden="true" />
                    <span>Aggiungi</span>
                  </button>
                </form>

                <div className="list-stack">
                  {departments.map((d) => (
                    <div
                      key={d.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span>{d.name}</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleDeleteDepartment(d.id)}
                        disabled={catalogBusy}
                        aria-label={`Elimina reparto ${d.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2 className="section-title">Ruoli operativi ({roles.length})</h2>
              </div>
              <div className="panel-body form-stack">
                <form onSubmit={handleAddRole} className="form-stack">
                  <div style={{ display: 'flex', gap: 8 }}>
                    <label className="sr-only" htmlFor="new-role-name">
                      Nome ruolo operativo
                    </label>
                    <input
                      id="new-role-name"
                      type="text"
                      className="input"
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="Nuovo ruolo (es. Bar)..."
                      disabled={catalogBusy}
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
                    onChange={(e) => setNewRoleDeptId(e.target.value)}
                    disabled={catalogBusy}
                  >
                    <option value="">Reparto opzionale (trasversale)</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </form>

                <div className="list-stack">
                  {roles.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div>
                        <span>{r.name}</span>
                        {r.departmentId ? (
                          <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>
                            ({deptMap.get(r.departmentId) ?? ''})
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleDeleteRole(r.id)}
                        disabled={catalogBusy}
                        aria-label={`Elimina ruolo ${r.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      <Modal
        isOpen={editing !== null}
        title={editing ? `Scheda: ${editing.fullName}` : 'Scheda collaboratore'}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditing(null)}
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
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={() => void handleConfirmDeactivate()}
      />
    </>
  );
}
