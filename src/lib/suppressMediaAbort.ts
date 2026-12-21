declare global {
  interface Window {
    __suqmaMediaPlayPatched?: boolean;
  }
}

let activeUntil = 0;

function isDetachedPlayAbort(err: unknown): boolean {
  const name =
    err instanceof Error
      ? err.name
      : String((err as { name?: unknown } | null)?.name || '');
  const msg =
    err instanceof Error
      ? err.message
      : String((err as { message?: unknown } | null)?.message || err || '');
  return (
    name === 'AbortError' &&
    /play\(\)\s*request was interrupted|media was removed from the document/i.test(msg)
  );
}

function patchMediaPlayOnce() {
  if (typeof window === 'undefined' || typeof HTMLMediaElement === 'undefined') return;
  if (window.__suqmaMediaPlayPatched) return;

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function patchedPlay(this: HTMLMediaElement): Promise<void> {
    const promise = origPlay.call(this);
    if (promise && typeof promise.catch === 'function') {
      return promise.catch((err: unknown) => {
        if (isDetachedPlayAbort(err) && (!this.isConnected || Date.now() <= activeUntil)) {
          return;
        }
        throw err;
      });
    }
    return promise;
  };

  window.__suqmaMediaPlayPatched = true;
}

export function armMediaPlayAbortGuard(windowMs = 5000) {
  if (typeof window === 'undefined') return;
  patchMediaPlayOnce();
  activeUntil = Math.max(activeUntil, Date.now() + windowMs);
}
