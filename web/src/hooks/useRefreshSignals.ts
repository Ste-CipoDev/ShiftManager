import { useEffect, useRef, useState } from 'react';

const PULL_THRESHOLD_PX = 68;

/**
 * Aggiorna automaticamente al ritorno sulla tab (visibilitychange)
 * e supporta pull-to-refresh touch dall'alto verso il basso su dispositivi mobili.
 */
export function useRefreshSignals(onRefresh: () => void, enabled: boolean) {
  const [pullDistance, setPullDistance] = useState(0);
  const startYRef = useRef<number | null>(null);
  const pullDistanceRef = useRef(0);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        onRefreshRef.current();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (window.scrollY > 4 || e.touches.length !== 1) {
        startYRef.current = null;
        return;
      }
      const touch = e.touches.item(0);
      startYRef.current = touch ? touch.clientY : null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || window.scrollY > 4) {
        return;
      }
      const touch = e.touches.item(0);
      if (!touch) {
        return;
      }
      const delta = touch.clientY - startYRef.current;
      if (delta > 0) {
        const clamped = Math.min(92, Math.round(delta * 0.55));
        pullDistanceRef.current = clamped;
        setPullDistance(clamped);
      } else {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    const onTouchEnd = () => {
      if (pullDistanceRef.current >= PULL_THRESHOLD_PX) {
        onRefreshRef.current();
      }
      startYRef.current = null;
      pullDistanceRef.current = 0;
      setPullDistance(0);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [enabled]);

  return { pullDistance, pullReady: pullDistance >= PULL_THRESHOLD_PX };
}
