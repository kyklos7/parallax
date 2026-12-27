import { useMemo, useRef } from 'react';

/**
 * Long-press handling for touch (and pen) pointers.
 *
 * Usage:
 *   const lp = useLongPress(({ clientX, clientY }) => openMenu(...), (e) => normalClick(e));
 *   <button {...lp} onContextMenu={...}>...</button>
 *
 * The hook ignores mouse pointers (desktop keeps right-click), cancels when the
 * finger moves more than a few pixels, and swallows the click that follows a
 * completed long-press so the primary action does not also fire.
 */
export function useLongPress(onLongPress, onClick, { delay = 480, moveTolerance = 12 } = {}) {
  const timer = useRef(null);
  const start = useRef(null);
  const suppressClick = useRef(false);

  return useMemo(() => {
    const clear = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      start.current = null;
    };
    return {
      onPointerDown(e) {
        if (e.pointerType === 'mouse') return;
        if (e.button != null && e.button > 0) return;
        suppressClick.current = false;
        start.current = { x: e.clientX, y: e.clientY, target: e.target };
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          const point = start.current;
          start.current = null;
          suppressClick.current = true;
          try {
            navigator.vibrate?.(10);
          } catch {
            /* ignore */
          }
          if (point && onLongPress) {
            onLongPress({ clientX: point.x, clientY: point.y, target: point.target });
          }
        }, delay);
      },
      onPointerMove(e) {
        if (!start.current) return;
        if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > moveTolerance) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
      onClick(e) {
        if (suppressClick.current) {
          suppressClick.current = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (onClick) onClick(e);
      },
    };
  }, [onLongPress, onClick, delay, moveTolerance]);
}
