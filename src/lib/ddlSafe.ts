export function isPgPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err);
  return code === '42501' || /must be owner of|permission denied for/i.test(msg);
}

export async function runSafeDdl(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (isPgPermissionError(err)) {
      return;
    }
    throw err;
  }
}
