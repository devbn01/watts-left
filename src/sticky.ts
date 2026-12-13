import { useEffect, useState, type RefObject } from 'react';

/** How far from the top of the window sticky bars sit: under the header on wide screens, at the very top on phones. */
export const stickyTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sticky-top')) || 0;

// Folding a bar's subtitles away changes its height, and the browser nudges the scroll position to keep the
// content still. Without some slack that nudge unsticks the bar again and it flickers.
const SLACK = 32;

/** Whether the bar placed right after `sentinel` has stuck. Follows the page's scrolling only while `active`. */
export function useStuck(sentinel: RefObject<HTMLElement>, active: boolean) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!active) return;
    const check = () => {
      const el = sentinel.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      setStuck((was) => (was ? top < stickyTop() + SLACK : top < stickyTop() - 0.5));
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [active, sentinel]);
  return stuck;
}
