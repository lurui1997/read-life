export function normalizeProgress(progress: number | null, finishReading: boolean): number | null {
  if (finishReading) return 100
  // Values outside 0-100 (or non-finite ones) are not real progress; treat them as unknown.
  if (progress != null && (!Number.isFinite(progress) || progress < 0 || progress > 100)) return null
  return progress
}
