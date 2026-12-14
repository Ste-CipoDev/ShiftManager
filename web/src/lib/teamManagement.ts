import type { Department, OperationalRole, Profile } from '../types/domain';

export const NO_DEPARTMENT_FILTER = '__NO_DEPT__';

export interface TeamSummary {
  readonly activeCount: number;
  readonly inactiveCount: number;
  readonly managerCount: number;
  readonly activeWithoutDepartmentCount: number;
  readonly inactiveWithoutDepartmentCount: number;
}

export interface ActiveProfilesFilter {
  readonly searchQuery: string;
  readonly departmentFilter: string;
}

export interface DepartmentUsage {
  readonly activeProfileCount: number;
  readonly inactiveProfileCount: number;
  readonly totalProfileCount: number;
  readonly linkedRoleCount: number;
}

export interface OperationalRoleUsage {
  readonly activeProfileCount: number;
  readonly inactiveProfileCount: number;
  readonly totalProfileCount: number;
}

export type CatalogNameValidationResult =
  | { readonly ok: true; readonly trimmedName: string }
  | { readonly ok: false; readonly message: string };

/**
 * Normalizza un nome di catalogo (reparto o ruolo operativo) per confronti coerenti in italiano.
 */
export function normalizeCatalogName(value: string): string {
  return value.trim().toLocaleLowerCase('it-IT');
}

/**
 * Calcola i contatori di riepilogo del team per la strip superiore della vista Manager.
 */
export function computeTeamSummary(profiles: readonly Profile[]): TeamSummary {
  let activeCount = 0;
  let inactiveCount = 0;
  let managerCount = 0;
  let activeWithoutDepartmentCount = 0;
  let inactiveWithoutDepartmentCount = 0;

  for (const profile of profiles) {
    if (profile.isActive) {
      activeCount += 1;
      if (profile.appRole === 'manager') {
        managerCount += 1;
      }
      if (profile.departmentId === null) {
        activeWithoutDepartmentCount += 1;
      }
    } else {
      inactiveCount += 1;
      if (profile.departmentId === null) {
        inactiveWithoutDepartmentCount += 1;
      }
    }
  }

  return {
    activeCount,
    inactiveCount,
    managerCount,
    activeWithoutDepartmentCount,
    inactiveWithoutDepartmentCount,
  };
}

/**
 * Filtra i soli collaboratori attivi per reparto (tutti, senza reparto, o ID specifico)
 * e per ricerca testuale parziale su nome completo, email o mansione.
 */
export function filterActiveProfiles(
  profiles: readonly Profile[],
  filter: ActiveProfilesFilter,
): readonly Profile[] {
  const normalizedQuery = normalizeCatalogName(filter.searchQuery);
  const deptFilter = filter.departmentFilter;

  return profiles.filter((profile) => {
    if (!profile.isActive) {
      return false;
    }

    if (deptFilter === NO_DEPARTMENT_FILTER) {
      if (profile.departmentId !== null) {
        return false;
      }
    } else if (deptFilter !== '') {
      if (profile.departmentId !== deptFilter) {
        return false;
      }
    }

    if (normalizedQuery === '') {
      return true;
    }

    return (
      profile.fullName.toLocaleLowerCase('it-IT').includes(normalizedQuery) ||
      profile.email.toLocaleLowerCase('it-IT').includes(normalizedQuery) ||
      profile.jobRole.toLocaleLowerCase('it-IT').includes(normalizedQuery)
    );
  });
}

/**
 * Calcola quanti profili (attivi e non attivi) e quanti ruoli operativi fanno riferimento a un reparto.
 */
export function getDepartmentUsage(
  departmentId: string,
  profiles: readonly Profile[],
  roles: readonly OperationalRole[],
): DepartmentUsage {
  let activeProfileCount = 0;
  let inactiveProfileCount = 0;
  let linkedRoleCount = 0;

  for (const profile of profiles) {
    if (profile.departmentId === departmentId) {
      if (profile.isActive) {
        activeProfileCount += 1;
      } else {
        inactiveProfileCount += 1;
      }
    }
  }

  for (const role of roles) {
    if (role.departmentId === departmentId) {
      linkedRoleCount += 1;
    }
  }

  return {
    activeProfileCount,
    inactiveProfileCount,
    totalProfileCount: activeProfileCount + inactiveProfileCount,
    linkedRoleCount,
  };
}

/**
 * Calcola quanti profili hanno la mansione principale corrispondente al ruolo operativo (confronto normalizzato).
 */
export function getOperationalRoleUsage(
  roleName: string,
  profiles: readonly Profile[],
): OperationalRoleUsage {
  const normalizedRole = normalizeCatalogName(roleName);
  if (normalizedRole === '') {
    return {
      activeProfileCount: 0,
      inactiveProfileCount: 0,
      totalProfileCount: 0,
    };
  }

  let activeProfileCount = 0;
  let inactiveProfileCount = 0;

  for (const profile of profiles) {
    if (normalizeCatalogName(profile.jobRole) === normalizedRole) {
      if (profile.isActive) {
        activeProfileCount += 1;
      } else {
        inactiveProfileCount += 1;
      }
    }
  }

  return {
    activeProfileCount,
    inactiveProfileCount,
    totalProfileCount: activeProfileCount + inactiveProfileCount,
  };
}

/**
 * Valida il nome di una nuova voce di catalogo (reparto o ruolo operativo) lato UI.
 * Nota: il vincolo UNIQUE su DB in schema.sql e case-sensitive; questo controllo
 * previene duplicati quasi-identici (maiuscole/minuscole o spazi superflui).
 */
export function validateCatalogEntryName(
  rawName: string,
  existingItems: readonly { readonly name: string }[],
  entityLabel: 'reparto' | 'ruolo operativo',
): CatalogNameValidationResult {
  const trimmedName = rawName.trim();
  if (trimmedName.length < 2) {
    return {
      ok: false,
      message: `Inserisci un nome per il ${entityLabel} di almeno 2 caratteri.`,
    };
  }

  const normalizedInput = normalizeCatalogName(trimmedName);
  const duplicate = existingItems.find(
    (item) => normalizeCatalogName(item.name) === normalizedInput,
  );
  if (duplicate) {
    return {
      ok: false,
      message: `Esiste già un ${entityLabel} chiamato "${duplicate.name}".`,
    };
  }

  return {
    ok: true,
    trimmedName,
  };
}

/**
 * Genera il messaggio informativo in testo piano per la conferma eliminazione reparto
 * descrivendo l'effetto reale del vincolo ON DELETE SET NULL su profili e ruoli.
 */
export function buildDeleteDepartmentMessage(
  departmentName: string,
  usage: DepartmentUsage,
): string {
  if (usage.totalProfileCount === 0 && usage.linkedRoleCount === 0) {
    return `Eliminare il reparto "${departmentName}"? Nessun collaboratore o ruolo operativo risulta collegato.`;
  }

  return (
    `Eliminare il reparto "${departmentName}"? ` +
    `Sono collegati ${usage.totalProfileCount} collaboratori (${usage.activeProfileCount} attivi, ${usage.inactiveProfileCount} non attivi) ` +
    `e ${usage.linkedRoleCount} ruoli operativi: i collaboratori resteranno senza reparto assegnato ` +
    `e i ruoli collegati diventeranno trasversali.`
  );
}

/**
 * Genera il messaggio informativo in testo piano per la conferma eliminazione ruolo operativo.
 */
export function buildDeleteRoleMessage(
  roleName: string,
  usage: OperationalRoleUsage,
): string {
  return (
    `Eliminare il ruolo operativo "${roleName}" dal catalogo? ` +
    `Verrà rimosso dai suggerimenti rapidi. Attualmente risulta indicato come mansione su ` +
    `${usage.totalProfileCount} collaboratori (${usage.activeProfileCount} attivi, ${usage.inactiveProfileCount} non attivi): ` +
    `le mansioni sui profili e le etichette sui turni già salvati resteranno invariate.`
  );
}

export type DeleteCatalogTarget =
  | { readonly kind: 'department'; readonly item: Department }
  | { readonly kind: 'role'; readonly item: OperationalRole };
