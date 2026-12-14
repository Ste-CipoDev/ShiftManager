export interface FocusTarget {
  readonly isConnected: boolean;
  focus: () => void;
}

export type FocusTrapAction<T> =
  | { readonly type: 'focus'; readonly target: T }
  | { readonly type: 'focus_container' }
  | { readonly type: 'allow_default' };

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function resolveTabNavigationIndex(
  key: string,
  currentIndex: number,
  count: number,
): number | null {
  if (
    !Number.isInteger(count) ||
    count <= 0 ||
    !Number.isInteger(currentIndex) ||
    currentIndex < 0 ||
    currentIndex >= count
  ) {
    return null;
  }

  switch (key) {
    case 'ArrowRight':
      return (currentIndex + 1) % count;
    case 'ArrowLeft':
      return (currentIndex - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

export function resolveFocusTrapAction<T>(
  elements: readonly T[],
  activeElement: T | null,
  shiftKey: boolean,
): FocusTrapAction<T> {
  if (elements.length === 0) {
    return { type: 'focus_container' };
  }

  const first = elements[0];
  const last = elements[elements.length - 1];
  if (first === undefined || last === undefined) {
    return { type: 'focus_container' };
  }

  const currentIndex = activeElement !== null ? elements.indexOf(activeElement) : -1;
  if (currentIndex === -1) {
    return { type: 'focus', target: shiftKey ? last : first };
  }

  if (shiftKey && currentIndex === 0) {
    return { type: 'focus', target: last };
  }

  if (!shiftKey && currentIndex === elements.length - 1) {
    return { type: 'focus', target: first };
  }

  return { type: 'allow_default' };
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
  return candidates.filter((el): el is HTMLElement => {
    if (!(el instanceof HTMLElement)) {
      return false;
    }
    if (el.hasAttribute('disabled')) {
      return false;
    }
    if (el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (el.closest('[inert]') !== null) {
      return false;
    }
    if (el.getClientRects().length === 0) {
      return false;
    }
    if (window.getComputedStyle(el).visibility === 'hidden') {
      return false;
    }
    return true;
  });
}

export function restoreFocusSafely(target: FocusTarget | null): boolean {
  if (target && target.isConnected) {
    target.focus();
    return true;
  }
  return false;
}
