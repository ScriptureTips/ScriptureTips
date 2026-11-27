/**
 * A page size as it's written: its millimeters, and for an ISO size its name first,
 * "A5 (148 × 210 mm)".
 */
export const paperName = (preset: string | null, mm: string): string =>
  preset && /^a\d$/.test(preset) ? `${preset.toUpperCase()} (${mm})` : mm;
