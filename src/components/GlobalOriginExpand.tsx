'use client';

import { useEffect, useRef } from 'react';

interface ClickOrigin {
  x: number;
  y: number;
  ts: number;
}

const INTERACTIVE_SELECTOR =
  'button, a, [role="button"], input[type="button"], input[type="submit"], summary, [tabindex]:not([tabindex="-1"])';

const ORIGIN_MAX_AGE_MS = 1800;

function isFixedOverlay(el: HTMLElement): boolean {
  return (
    el.classList.contains('fixed') &&
    el.classList.contains('inset-0') &&
    !el.hasAttribute('data-origin-expand-skip') &&
    !el.closest('[data-origin-expand-skip]')
  );
}

function findPanelInsideOverlay(overlay: HTMLElement): HTMLElement | null {
  const children = Array.from(overlay.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement
  );

  // Kasus backdrop berdiri sendiri (mis. floating menu sibling di SparepartModule)
  if (children.length === 0) {
    const sib = overlay.nextElementSibling;
    if (sib instanceof HTMLElement) {
      const pos = window.getComputedStyle(sib).position;
      if (pos === 'fixed' || pos === 'absolute') return sib;
    }
    return null;
  }

  if (children.length === 1) {
    return children[0];
  }

  // Jika ada backdrop + panel dalam 1 wrapper, ambil elemen konten utama (bukan full-screen backdrop)
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i];
    if (child.classList.contains('inset-0')) continue;
    const r = child.getBoundingClientRect();
    if (r.width > 40 && r.height > 40 && (r.width < vw * 0.99 || r.height < vh * 0.99)) {
      return child;
    }
  }

  return children[children.length - 1];
}

function animateOriginExpand(overlay: HTMLElement, origin: ClickOrigin | null) {
  if (overlay.dataset.originExpanded === '1') return;
  overlay.dataset.originExpanded = '1';
  overlay.setAttribute('data-suqma-popup', 'true');

  const panel = findPanelInsideOverlay(overlay);
  if (!panel || panel.dataset.originExpanded === '1') return;
  panel.dataset.originExpanded = '1';

  const rect = panel.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) return;

  const isFreshOrigin = Boolean(origin && Date.now() - origin.ts <= ORIGIN_MAX_AGE_MS);
  const ox = isFreshOrigin && origin ? origin.x : rect.left + rect.width / 2;
  const oy = isFreshOrigin && origin ? origin.y : rect.top + rect.height / 2;

  // Batasi jarak titik asal ekstrem agar ekspansi tetap terasa rapat dan presisi
  const rawOriginX = ox - rect.left;
  const rawOriginY = oy - rect.top;
  const clampedOriginX = Math.max(-rect.width * 0.65, Math.min(rect.width * 1.65, rawOriginX));
  const clampedOriginY = Math.max(-rect.height * 0.65, Math.min(rect.height * 1.65, rawOriginY));

  const prevOrigin = panel.style.transformOrigin;
  const prevWillChange = panel.style.willChange;
  panel.style.transformOrigin = `${Math.round(clampedOriginX)}px ${Math.round(clampedOriginY)}px`;
  panel.style.willChange = 'transform, opacity';

  // Fade backdrop singkat agar fokus tertuju pada ekspansi panel
  if (typeof overlay.animate === 'function') {
    overlay.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 180,
      easing: 'ease-out',
    });
  }

  // Morph / Origin Expand identik dengan kurva pegas 9-dot App Switcher
  if (typeof panel.animate === 'function') {
    const anim = panel.animate(
      [
        { opacity: 0, transform: 'scale(0.08)' },
        { opacity: 1, offset: 0.42 },
        { opacity: 1, transform: 'scale(1)' },
      ],
      {
        duration: 300,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    );

    const cleanup = () => {
      panel.style.transformOrigin = prevOrigin;
      panel.style.willChange = prevWillChange;
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  } else {
    panel.style.transformOrigin = prevOrigin;
    panel.style.willChange = prevWillChange;
  }
}

export default function GlobalOriginExpand() {
  const lastOriginRef = useRef<ClickOrigin | null>(null);

  useEffect(() => {
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const recordFromElement = (el: Element | null, fallbackX?: number, fallbackY?: number) => {
      if (el instanceof HTMLElement) {
        const trigger = el.closest(INTERACTIVE_SELECTOR) ?? el;
        const rect = trigger.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          lastOriginRef.current = {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            ts: Date.now(),
          };
          return;
        }
      }
      if (typeof fallbackX === 'number' && typeof fallbackY === 'number' && (fallbackX > 0 || fallbackY > 0)) {
        lastOriginRef.current = { x: fallbackX, y: fallbackY, ts: Date.now() };
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      recordFromElement(target, e.clientX, e.clientY);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        recordFromElement(active);
      }
    };

    const observer = new MutationObserver((mutations) => {
      if (reducedMotionQuery.matches) return;

      const overlays = new Set<HTMLElement>();
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (isFixedOverlay(node)) {
            overlays.add(node);
          } else {
            const nested = node.querySelectorAll<HTMLElement>('.fixed.inset-0');
            nested.forEach((el) => {
              if (isFixedOverlay(el)) overlays.add(el);
            });
          }
        }
      }

      if (overlays.size === 0) return;
      const origin = lastOriginRef.current;
      overlays.forEach((overlay) => animateOriginExpand(overlay, origin));
    });

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      observer.disconnect();
    };
  }, []);

  return null;
}
