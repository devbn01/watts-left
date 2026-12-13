import { useEffect, useRef, type ReactNode } from 'react';

// The Lens orb: a soft blob of three droplets merging into a pale core. Used only where the person acts.
const SIZES = {
  L: { blur: 8, rim: 2.6, shadow: 6, dy: 6 },
  M: { blur: 5, rim: 1.8, shadow: 4, dy: 4 },
  S: { blur: 2.2, rim: 1, shadow: 1.6, dy: 1.5 },
};

/** The SVG filters every orb uses: goo, a hairline rim that follows the wobble, and a drop shadow. Render once. */
export function LensFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        {Object.entries(SIZES).map(([key, z]) => (
          <filter key={key} id={`lens-rim-${key}`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur in="SourceGraphic" stdDeviation={z.blur} result="bl" />
            <feColorMatrix in="bl" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 20 -9" result="goo" />
            <feMorphology in="goo" operator="erode" radius={z.rim} result="er" />
            <feComposite in="goo" in2="er" operator="out" result="edge" />
            <feFlood floodColor="#0f1115" floodOpacity={0.16} result="rc" />
            <feComposite in="rc" in2="edge" operator="in" result="rim" />
            <feGaussianBlur in="goo" stdDeviation={z.shadow} result="sb" />
            <feOffset in="sb" dy={z.dy} result="so" />
            <feFlood floodColor="#0f1115" floodOpacity={0.22} result="sc" />
            <feComposite in="sc" in2="so" operator="in" result="sh" />
            <feMerge>
              <feMergeNode in="sh" />
              <feMergeNode in="goo" />
              <feMergeNode in="rim" />
            </feMerge>
          </filter>
        ))}
      </defs>
    </svg>
  );
}

export function LensOrb({ size }: { size: number }) {
  const key = size >= 80 ? 'L' : size >= 40 ? 'M' : 'S';
  return (
    <span className="orb" style={{ width: size, height: size, filter: `url(#lens-rim-${key})` }} aria-hidden="true">
      <i className="orb-core" />
      <i className="orb-a" />
      <i className="orb-b" />
      <i className="orb-c" />
    </span>
  );
}

/**
 * Lens over the Usage and Meters screens: a panel that slides in from the right (a full-screen sheet on narrow
 * screens) and slides away again, leaving you where you were. Focus goes back to whatever opened it.
 */
export function LensDrawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    if (open) opener.current = document.activeElement;
    else if (opener.current instanceof HTMLElement) {
      opener.current.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [open]);
  return (
    <div className={`lens-drawer ${open ? 'open' : ''}`}>
      <div className="lens-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="lens-sheet" role="dialog" aria-modal="true" aria-label="Wattson">
        {children}
      </div>
    </div>
  );
}
