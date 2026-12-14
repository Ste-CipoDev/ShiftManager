import { describe, expect, it } from 'vitest';
import {
  NO_DEPARTMENT_FILTER,
  buildDeleteDepartmentMessage,
  buildDeleteRoleMessage,
  computeTeamSummary,
  filterActiveProfiles,
  getDepartmentUsage,
  getOperationalRoleUsage,
  normalizeCatalogName,
  validateCatalogEntryName,
} from './teamManagement';
import type { OperationalRole, Profile } from '../types/domain';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'prof-1',
    fullName: 'Mario Rossi',
    email: 'mario.rossi@example.com',
    appRole: 'employee',
    jobRole: 'Cassa',
    departmentId: 'dept-1',
    contractWeeklyHours: 40,
    maxWeeklyHours: 48,
    minRestHours: 11,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRole(overrides: Partial<OperationalRole> = {}): OperationalRole {
  return {
    id: 'role-1',
    name: 'Cassa',
    departmentId: 'dept-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('normalizeCatalogName', () => {
  it('esegue trim e lowercase in locale it-IT', () => {
    expect(normalizeCatalogName('  Cassa & Front-Office  ')).toBe('cassa & front-office');
    expect(normalizeCatalogName('SALA')).toBe('sala');
  });
});

describe('computeTeamSummary', () => {
  it('1. calcola correttamente attivi, non attivi, soli manager attivi e profili senza reparto', () => {
    const profiles: Profile[] = [
      makeProfile({ id: 'm1', appRole: 'manager', isActive: true, departmentId: 'dept-1' }),
      makeProfile({ id: 'm2', appRole: 'manager', isActive: true, departmentId: null }),
      // Un manager non attivo non deve essere conteggiato in managerCount
      makeProfile({ id: 'm3', appRole: 'manager', isActive: false, departmentId: null }),
      makeProfile({ id: 'e1', appRole: 'employee', isActive: true, departmentId: 'dept-1' }),
      makeProfile({ id: 'e2', appRole: 'employee', isActive: true, departmentId: null }),
      makeProfile({ id: 'e3', appRole: 'employee', isActive: false, departmentId: 'dept-2' }),
      makeProfile({ id: 'e4', appRole: 'employee', isActive: false, departmentId: null }),
    ];

    expect(computeTeamSummary(profiles)).toEqual({
      activeCount: 4,
      inactiveCount: 3,
      managerCount: 2,
      activeWithoutDepartmentCount: 2,
      inactiveWithoutDepartmentCount: 2,
    });
  });

  it('restituisce tutti zeri per lista vuota', () => {
    expect(computeTeamSummary([])).toEqual({
      activeCount: 0,
      inactiveCount: 0,
      managerCount: 0,
      activeWithoutDepartmentCount: 0,
      inactiveWithoutDepartmentCount: 0,
    });
  });
});

describe('filterActiveProfiles', () => {
  const profiles: Profile[] = [
    makeProfile({
      id: 'p1',
      fullName: 'Giulia Bianchi',
      email: 'giulia@azienda.it',
      jobRole: 'Responsabile Sala',
      departmentId: 'dept-sala',
      isActive: true,
    }),
    makeProfile({
      id: 'p2',
      fullName: 'Luca Verdi',
      email: 'luca.verdi@azienda.it',
      jobRole: 'Magazziniere',
      departmentId: 'dept-mag',
      isActive: true,
    }),
    makeProfile({
      id: 'p3',
      fullName: 'Anna Neri',
      email: 'anna.neri@azienda.it',
      jobRole: 'Barista',
      departmentId: null,
      isActive: true,
    }),
    makeProfile({
      id: 'p4',
      fullName: 'Paolo Gialli',
      email: 'paolo@azienda.it',
      jobRole: 'Barista',
      departmentId: null,
      isActive: false,
    }),
  ];

  it('2. esclude i profili non attivi e filtra per reparto, senza reparto e query su nome/email/mansione', () => {
    expect(
      filterActiveProfiles(profiles, { searchQuery: '', departmentFilter: '' }).map((p) => p.id),
    ).toEqual(['p1', 'p2', 'p3']);

    expect(
      filterActiveProfiles(profiles, {
        searchQuery: '',
        departmentFilter: NO_DEPARTMENT_FILTER,
      }).map((p) => p.id),
    ).toEqual(['p3']);

    expect(
      filterActiveProfiles(profiles, { searchQuery: '', departmentFilter: 'dept-sala' }).map(
        (p) => p.id,
      ),
    ).toEqual(['p1']);

    // Match parziale su nome (case-insensitive e con spazi)
    expect(
      filterActiveProfiles(profiles, { searchQuery: '  giuLIA ', departmentFilter: '' }).map(
        (p) => p.id,
      ),
    ).toEqual(['p1']);

    // Match parziale su email
    expect(
      filterActiveProfiles(profiles, { searchQuery: 'luca.verdi@', departmentFilter: '' }).map(
        (p) => p.id,
      ),
    ).toEqual(['p2']);

    // Match parziale su mansione (esclude p4 che non è attivo)
    expect(
      filterActiveProfiles(profiles, { searchQuery: 'barista', departmentFilter: '' }).map(
        (p) => p.id,
      ),
    ).toEqual(['p3']);

    // Combinazione reparto + ricerca senza risultati
    expect(
      filterActiveProfiles(profiles, { searchQuery: 'barista', departmentFilter: 'dept-sala' }),
    ).toEqual([]);
  });
});

describe('getDepartmentUsage', () => {
  it('3. conteggia profili attivi, non attivi, totali e ruoli operativi collegati al reparto', () => {
    const profiles: Profile[] = [
      makeProfile({ id: 'p1', departmentId: 'dept-1', isActive: true }),
      makeProfile({ id: 'p2', departmentId: 'dept-1', isActive: true }),
      makeProfile({ id: 'p3', departmentId: 'dept-1', isActive: false }),
      makeProfile({ id: 'p4', departmentId: 'dept-2', isActive: true }),
      makeProfile({ id: 'p5', departmentId: null, isActive: true }),
    ];
    const roles: OperationalRole[] = [
      makeRole({ id: 'r1', name: 'Cassa', departmentId: 'dept-1' }),
      makeRole({ id: 'r2', name: 'Accoglienza', departmentId: 'dept-1' }),
      makeRole({ id: 'r3', name: 'Bar', departmentId: null }),
    ];

    expect(getDepartmentUsage('dept-1', profiles, roles)).toEqual({
      activeProfileCount: 2,
      inactiveProfileCount: 1,
      totalProfileCount: 3,
      linkedRoleCount: 2,
    });

    expect(getDepartmentUsage('dept-unused', profiles, roles)).toEqual({
      activeProfileCount: 0,
      inactiveProfileCount: 0,
      totalProfileCount: 0,
      linkedRoleCount: 0,
    });
  });
});

describe('getOperationalRoleUsage', () => {
  it('4. confronta jobRole in modo normalizzato (trim + case-insensitive) su attivi e non attivi', () => {
    const profiles: Profile[] = [
      makeProfile({ id: 'p1', jobRole: 'Cassa', isActive: true }),
      makeProfile({ id: 'p2', jobRole: '  cassa ', isActive: false }),
      makeProfile({ id: 'p3', jobRole: 'CASSA', isActive: true }),
      makeProfile({ id: 'p4', jobRole: 'Sala', isActive: true }),
    ];

    expect(getOperationalRoleUsage('cassa', profiles)).toEqual({
      activeProfileCount: 2,
      inactiveProfileCount: 1,
      totalProfileCount: 3,
    });

    expect(getOperationalRoleUsage('Cucina', profiles)).toEqual({
      activeProfileCount: 0,
      inactiveProfileCount: 0,
      totalProfileCount: 0,
    });

    expect(getOperationalRoleUsage('   ', profiles)).toEqual({
      activeProfileCount: 0,
      inactiveProfileCount: 0,
      totalProfileCount: 0,
    });
  });
});

describe('validateCatalogEntryName', () => {
  const existing = [{ name: 'Cassa & Front-Office' }, { name: 'Magazzino' }];

  it('5. rifiuta nomi sotto i 2 caratteri, rileva duplicati quasi-identici citando item.name e restituisce trimmedName valido', () => {
    expect(validateCatalogEntryName('   ', existing, 'reparto')).toEqual({
      ok: false,
      message: 'Inserisci un nome per il reparto di almeno 2 caratteri.',
    });

    expect(validateCatalogEntryName(' A ', existing, 'ruolo operativo')).toEqual({
      ok: false,
      message: 'Inserisci un nome per il ruolo operativo di almeno 2 caratteri.',
    });

    const dupDept = validateCatalogEntryName('  magazzino ', existing, 'reparto');
    expect(dupDept.ok).toBe(false);
    if (!dupDept.ok) {
      expect(dupDept.message).toContain('Magazzino');
    }

    const dupRole = validateCatalogEntryName('cassa & front-office', existing, 'ruolo operativo');
    expect(dupRole.ok).toBe(false);
    if (!dupRole.ok) {
      expect(dupRole.message).toContain('Cassa & Front-Office');
    }

    expect(validateCatalogEntryName('  Cucina Calda  ', existing, 'reparto')).toEqual({
      ok: true,
      trimmedName: 'Cucina Calda',
    });
  });
});

describe('buildDeleteDepartmentMessage e buildDeleteRoleMessage', () => {
  it('6. genera testo piano con conteggi reali ed effetti reali per reparto e ruolo operativo', () => {
    const deptMsgUsed = buildDeleteDepartmentMessage('Sala', {
      activeProfileCount: 3,
      inactiveProfileCount: 1,
      totalProfileCount: 4,
      linkedRoleCount: 2,
    });
    expect(deptMsgUsed).toContain('Sala');
    expect(deptMsgUsed).toContain('4 collaboratori');
    expect(deptMsgUsed).toContain('3 attivi');
    expect(deptMsgUsed).toContain('1 non attivi');
    expect(deptMsgUsed).toContain('2 ruoli operativi');
    expect(deptMsgUsed).toContain('senza reparto');
    expect(deptMsgUsed).not.toMatch(/<[^>]+>/);

    const deptMsgEmpty = buildDeleteDepartmentMessage('Cucina', {
      activeProfileCount: 0,
      inactiveProfileCount: 0,
      totalProfileCount: 0,
      linkedRoleCount: 0,
    });
    expect(deptMsgEmpty).toContain('Cucina');
    expect(deptMsgEmpty).toContain('Nessun collaboratore o ruolo operativo');

    const roleMsg = buildDeleteRoleMessage('Barista', {
      activeProfileCount: 2,
      inactiveProfileCount: 1,
      totalProfileCount: 3,
    });
    expect(roleMsg).toContain('Barista');
    expect(roleMsg).toContain('suggerimenti');
    expect(roleMsg).toContain('3 collaboratori');
    expect(roleMsg).toContain('2 attivi');
    expect(roleMsg).toContain('1 non attivi');
    expect(roleMsg).toContain('mansioni sui profili');
    expect(roleMsg).toContain('etichette sui turni');
    expect(roleMsg).not.toMatch(/<[^>]+>/);
  });
});
