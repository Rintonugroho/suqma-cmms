'use client';

import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

type DockSide = 'left' | 'right';
type DockVertical = 'top' | 'bottom';

interface SavedDockPos {
  side: DockSide;
  yRatio: number;
}

interface DockCoords {
  left: number;
  top: number;
}

interface DraggableFabDockProps {
  storageKey?: string;
  className?: string;
  children: ReactNode;
}

const DEFAULT_POS: SavedDockPos = { side: 'right', yRatio: 1 };
const DRAG_THRESHOLD_PX = 7;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function getSafeBounds(width: number, height: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw < 1024;
  const marginX = isMobile ? 10 : 16;
  const topSafe = isMobile ? 58 : 62;
  const bottomSafe = isMobile ? 78 : 18;
  const minLeft = marginX;
  const maxLeft = Math.max(minLeft, vw - width - marginX);
  const minTop = topSafe;
  const maxTop = Math.max(minTop, vh - height - bottomSafe);
  return { vw, vh, minLeft, maxLeft, minTop, maxTop };
}

function readSavedPos(storageKey: string): SavedDockPos {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return DEFAULT_POS;
    const parsed = JSON.parse(raw) as Partial<SavedDockPos>;
    const side: DockSide = parsed.side === 'left' ? 'left' : 'right';
    const yRatio =
      typeof parsed.yRatio === 'number' && Number.isFinite(parsed.yRatio)
        ? clamp(parsed.yRatio, 0, 1)
        : 1;
    return { side, yRatio };
  } catch {
    return DEFAULT_POS;
  }
}

function writeSavedPos(storageKey: string, pos: SavedDockPos) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(pos));
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

export default function DraggableFabDock({
  storageKey = 'suqma_fab_dock_pos',
  className = '',
  children,
}: DraggableFabDockProps) {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const savedPosRef = useRef<SavedDockPos>(DEFAULT_POS);
  const coordsRef = useRef<DockCoords | null>(null);
  const isDraggingRef = useRef(false);
  const suppressClickUntilRef = useRef(0);

  const [coords, setCoords] = useState<DockCoords | null>(null);
  const [side, setSide] = useState<DockSide>('right');
  const [vertical, setVertical] = useState<DockVertical>('bottom');
  const [isDragging, setIsDragging] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const applySavedPosition = useCallback((pos: SavedDockPos) => {
    const el = dockRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const { vh, minLeft, maxLeft, minTop, maxTop } = getSafeBounds(rect.width, rect.height);
    const left = pos.side === 'left' ? minLeft : maxLeft;
    const top = Math.round(minTop + clamp(pos.yRatio, 0, 1) * (maxTop - minTop));
    const nextCoords: DockCoords = { left: Math.round(left), top };

    savedPosRef.current = pos;
    coordsRef.current = nextCoords;
    setSide(pos.side);
    setVertical(top + rect.height / 2 < vh / 2 ? 'top' : 'bottom');
    setCoords(nextCoords);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', onMqChange);

    const initial = readSavedPos(storageKey);
    savedPosRef.current = initial;
    applySavedPosition(initial);

    const onResize = () => {
      if (!isDraggingRef.current) {
        applySavedPosition(savedPosRef.current);
      }
    };
    window.addEventListener('resize', onResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && dockRef.current) {
      ro = new ResizeObserver(() => {
        if (!isDraggingRef.current) {
          applySavedPosition(savedPosRef.current);
        }
      });
      ro.observe(dockRef.current);
    }

    return () => {
      mq.removeEventListener?.('change', onMqChange);
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [storageKey, applySavedPosition]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = dockRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const pointerId = e.pointerId;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startLeft = coordsRef.current ? coordsRef.current.left : rect.left;
    const startTop = coordsRef.current ? coordsRef.current.top : rect.top;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;

      if (!moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        moved = true;
        isDraggingRef.current = true;
        suppressClickUntilRef.current = Date.now() + 450;
        setIsDragging(true);
        try {
          window.getSelection()?.removeAllRanges();
        } catch {}
      }

      if (!moved) return;

      const curRect = dockRef.current?.getBoundingClientRect() ?? rect;
      const { minLeft, maxLeft, minTop, maxTop } = getSafeBounds(curRect.width, curRect.height);
      const nextLeft = Math.round(clamp(startLeft + dx, minLeft, maxLeft));
      const nextTop = Math.round(clamp(startTop + dy, minTop, maxTop));

      coordsRef.current = { left: nextLeft, top: nextTop };
      setCoords({ left: nextLeft, top: nextTop });
    };

    const finishDrag = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);

      if (!moved) return;

      isDraggingRef.current = false;
      suppressClickUntilRef.current = Date.now() + 450;
      setIsDragging(false);

      const curRect = dockRef.current?.getBoundingClientRect() ?? rect;
      const current = coordsRef.current ?? { left: curRect.left, top: curRect.top };
      const { vw, minTop, maxTop } = getSafeBounds(curRect.width, curRect.height);

      const centerX = current.left + curRect.width / 2;
      const snappedSide: DockSide = centerX < vw / 2 ? 'left' : 'right';
      const rangeY = maxTop - minTop;
      const yRatio = rangeY > 0 ? clamp((current.top - minTop) / rangeY, 0, 1) : 1;

      const nextPos: SavedDockPos = { side: snappedSide, yRatio };
      writeSavedPos(storageKey, nextPos);
      applySavedPosition(nextPos);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const handleClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickUntilRef.current = 0;
    }
  };

  const handleResetPosition = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    writeSavedPos(storageKey, DEFAULT_POS);
    applySavedPosition(DEFAULT_POS);
  };

  const style: CSSProperties = {
    position: 'fixed',
    left: coords ? `${coords.left}px` : undefined,
    top: coords ? `${coords.top}px` : undefined,
    right: coords ? 'auto' : undefined,
    bottom: coords ? 'auto' : undefined,
    alignItems: side === 'left' ? 'flex-start' : 'flex-end',
    touchAction: 'none',
    userSelect: 'none',
    cursor: isDragging ? 'grabbing' : undefined,
    transition:
      isDragging || prefersReducedMotion || !coords
        ? 'none'
        : 'left 280ms cubic-bezier(0.22, 1, 0.36, 1), top 280ms cubic-bezier(0.22, 1, 0.36, 1)',
    ...(coords ? {} : { visibility: 'hidden' }),
  };

  return (
    <div
      ref={dockRef}
      data-fab-dock="true"
      data-fab-side={side}
      data-fab-vertical={vertical}
      data-fab-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={handlePointerDown}
      onClickCapture={handleClickCapture}
      style={style}
      className={className}
    >
      <div
        role="presentation"
        onDoubleClick={handleResetPosition}
        title="Geser posisi tombol ke kiri/kanan • Klik 2x untuk reset ke kanan bawah"
        className={`flex cursor-grab items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-sm backdrop-blur transition-colors active:cursor-grabbing ${
          isDragging
            ? 'border-sky-500 bg-sky-600 text-white'
            : 'border-slate-300/90 bg-white/90 text-slate-500 hover:border-sky-400 hover:text-sky-700'
        }`}
      >
        <svg viewBox="0 0 16 10" fill="currentColor" className="h-2.5 w-3.5 shrink-0" aria-hidden="true">
          <circle cx="3" cy="2.5" r="1.3" />
          <circle cx="8" cy="2.5" r="1.3" />
          <circle cx="13" cy="2.5" r="1.3" />
          <circle cx="3" cy="7.5" r="1.3" />
          <circle cx="8" cy="7.5" r="1.3" />
          <circle cx="13" cy="7.5" r="1.3" />
        </svg>
        <span className="leading-none">Geser</span>
      </div>
      {children}
    </div>
  );
}
