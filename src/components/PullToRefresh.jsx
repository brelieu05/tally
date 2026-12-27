import { useRef, useState } from 'react';

// Custom pull-to-refresh. Installed PWAs on iOS have no native
// pull-to-refresh, and overscroll-behavior: none (set in App.css to
// stop rubber-banding) disables it in the browser too, so the gesture
// is implemented here: pull down from the very top of the page,
// release past the threshold, onRefresh runs.
const THRESHOLD = 64; // px of pull (after resistance) that triggers refresh
const MAX_PULL = 110;

export default function PullToRefresh({ onRefresh, children }) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef(null);
  const pulling = useRef(false);

  function atTop() {
    const el = document.scrollingElement;
    return !el || el.scrollTop <= 0;
  }

  function onTouchStart(e) {
    if (refreshing || !atTop()) { startY.current = null; return; }
    startY.current = e.touches[0].clientY;
    pulling.current = false;
  }

  function onTouchMove(e) {
    if (startY.current === null || refreshing) return;
    const dy = e.touches[0].clientY - startY.current;
    if (dy <= 0) {
      if (pulling.current) { pulling.current = false; setPull(0); }
      return;
    }
    if (!atTop()) { startY.current = null; setPull(0); return; }
    pulling.current = true;
    // Resistance: content follows at half speed, capped
    setPull(Math.min(MAX_PULL, dy * 0.5));
  }

  async function onTouchEnd() {
    const shouldRefresh = pulling.current && pull >= THRESHOLD;
    startY.current = null;
    pulling.current = false;
    if (!shouldRefresh) { setPull(0); return; }
    setRefreshing(true);
    setPull(48);
    try {
      await Promise.all([
        onRefresh?.(),
        new Promise(r => setTimeout(r, 500)), // keep spinner visible briefly
      ]);
    } finally {
      setRefreshing(false);
      setPull(0);
    }
  }

  const progress = Math.min(1, pull / THRESHOLD);

  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div
        className="ptr-indicator"
        style={{
          opacity: pull > 4 || refreshing ? 1 : 0,
          transform: `translate(-50%, ${pull - 36}px)`,
        }}
      >
        <div
          className={`ptr-spinner${refreshing ? ' ptr-spinner--spinning' : ''}`}
          style={refreshing ? undefined : { transform: `rotate(${progress * 270}deg)` }}
        />
      </div>
      <div
        style={{
          transform: pull ? `translateY(${pull}px)` : undefined,
          transition: pulling.current ? 'none' : 'transform 0.25s ease',
        }}
      >
        {children}
      </div>
    </div>
  );
}
