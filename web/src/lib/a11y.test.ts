import { describe, expect, it } from 'vitest';
import {
  resolveFocusTrapAction,
  resolveTabNavigationIndex,
  restoreFocusSafely,
  type FocusTarget,
} from './a11y';

describe('resolveTabNavigationIndex', () => {
  it('gestisce ArrowRight e ArrowLeft con wrap-around', () => {
    expect(resolveTabNavigationIndex('ArrowRight', 0, 7)).toBe(1);
    expect(resolveTabNavigationIndex('ArrowRight', 6, 7)).toBe(0);
    expect(resolveTabNavigationIndex('ArrowLeft', 3, 7)).toBe(2);
    expect(resolveTabNavigationIndex('ArrowLeft', 0, 7)).toBe(6);
  });

  it('gestisce Home ed End', () => {
    expect(resolveTabNavigationIndex('Home', 4, 7)).toBe(0);
    expect(resolveTabNavigationIndex('End', 1, 7)).toBe(6);
  });

  it('gestisce count === 1 rimanendo su indice 0', () => {
    expect(resolveTabNavigationIndex('ArrowRight', 0, 1)).toBe(0);
    expect(resolveTabNavigationIndex('ArrowLeft', 0, 1)).toBe(0);
    expect(resolveTabNavigationIndex('Home', 0, 1)).toBe(0);
    expect(resolveTabNavigationIndex('End', 0, 1)).toBe(0);
  });

  it('ritorna null per count <= 0 o indici non validi', () => {
    expect(resolveTabNavigationIndex('ArrowRight', 0, 0)).toBeNull();
    expect(resolveTabNavigationIndex('ArrowRight', 0, -3)).toBeNull();
    expect(resolveTabNavigationIndex('ArrowRight', -1, 7)).toBeNull();
    expect(resolveTabNavigationIndex('ArrowRight', 7, 7)).toBeNull();
    expect(resolveTabNavigationIndex('ArrowRight', 1.5, 7)).toBeNull();
    expect(resolveTabNavigationIndex('ArrowRight', Number.NaN, 7)).toBeNull();
  });

  it('ritorna null per tasti non gestiti', () => {
    expect(resolveTabNavigationIndex('Enter', 2, 7)).toBeNull();
    expect(resolveTabNavigationIndex('Space', 2, 7)).toBeNull();
    expect(resolveTabNavigationIndex(' ', 2, 7)).toBeNull();
    expect(resolveTabNavigationIndex('Tab', 2, 7)).toBeNull();
    expect(resolveTabNavigationIndex('ArrowUp', 2, 7)).toBeNull();
  });
});

describe('resolveFocusTrapAction', () => {
  it('ritorna focus_container quando la lista è vuota', () => {
    expect(resolveFocusTrapAction<string>([], null, false)).toEqual({ type: 'focus_container' });
    expect(resolveFocusTrapAction<string>([], 'a', true)).toEqual({ type: 'focus_container' });
  });

  it('mantiene il focus sul singolo elemento per Tab e Shift+Tab', () => {
    const only = { id: 'only' };
    expect(resolveFocusTrapAction([only], only, false)).toEqual({
      type: 'focus',
      target: only,
    });
    expect(resolveFocusTrapAction([only], only, true)).toEqual({
      type: 'focus',
      target: only,
    });
  });

  it('esegue il wrap da first con Shift+Tab verso last e da last con Tab verso first', () => {
    const first = { id: 'first' };
    const middle = { id: 'middle' };
    const last = { id: 'last' };
    const elements = [first, middle, last];

    expect(resolveFocusTrapAction(elements, first, true)).toEqual({
      type: 'focus',
      target: last,
    });
    expect(resolveFocusTrapAction(elements, last, false)).toEqual({
      type: 'focus',
      target: first,
    });
  });

  it('ritorna allow_default per elemento intermedio o direzione non al bordo', () => {
    const first = { id: 'first' };
    const middle = { id: 'middle' };
    const last = { id: 'last' };
    const elements = [first, middle, last];

    expect(resolveFocusTrapAction(elements, middle, false)).toEqual({ type: 'allow_default' });
    expect(resolveFocusTrapAction(elements, middle, true)).toEqual({ type: 'allow_default' });
    expect(resolveFocusTrapAction(elements, first, false)).toEqual({ type: 'allow_default' });
    expect(resolveFocusTrapAction(elements, last, true)).toEqual({ type: 'allow_default' });
  });

  it('gestisce activeElement null o esterno alla lista', () => {
    const first = { id: 'first' };
    const last = { id: 'last' };
    const outside = { id: 'outside' };
    const elements = [first, last];

    expect(resolveFocusTrapAction(elements, null, false)).toEqual({
      type: 'focus',
      target: first,
    });
    expect(resolveFocusTrapAction(elements, null, true)).toEqual({
      type: 'focus',
      target: last,
    });
    expect(resolveFocusTrapAction(elements, outside, false)).toEqual({
      type: 'focus',
      target: first,
    });
    expect(resolveFocusTrapAction(elements, outside, true)).toEqual({
      type: 'focus',
      target: last,
    });
  });
});

describe('restoreFocusSafely', () => {
  it('ritorna false senza lanciare quando target è null', () => {
    expect(restoreFocusSafely(null)).toBe(false);
  });

  it('non chiama focus() e ritorna false se isConnected è false', () => {
    let focused = false;
    const target: FocusTarget = {
      isConnected: false,
      focus: () => {
        focused = true;
      },
    };

    expect(restoreFocusSafely(target)).toBe(false);
    expect(focused).toBe(false);
  });

  it('chiama focus() e ritorna true se isConnected è true', () => {
    let focused = false;
    const target: FocusTarget = {
      isConnected: true,
      focus: () => {
        focused = true;
      },
    };

    expect(restoreFocusSafely(target)).toBe(true);
    expect(focused).toBe(true);
  });
});
