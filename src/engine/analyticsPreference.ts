/**
 * Explicit user-controlled analytics preference helper.
 * Tracks anonymous page-view routes only (never file names, rows, column names, or SQL).
 */
export const ANALYTICS_OPT_OUT_KEY = 'schemabrief-analytics-opt-out';

export function isAnalyticsOptedOut(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ANALYTICS_OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAnalyticsOptOut(optedOut: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (optedOut) {
      window.localStorage.setItem(ANALYTICS_OPT_OUT_KEY, '1');
    } else {
      window.localStorage.removeItem(ANALYTICS_OPT_OUT_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
}
