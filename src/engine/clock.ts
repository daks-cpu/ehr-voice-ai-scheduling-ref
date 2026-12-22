export const SYNTHETIC_NOW_ISO = '2026-12-22T14:15:00-05:00';
export const SYNTHETIC_TZ_OFFSET = '-0500';

export function toHl7Dtm(iso: string = SYNTHETIC_NOW_ISO): string {
  const match = iso.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})([+-]\d{2}):?(\d{2})$/,
  );
  if (!match) {
    throw new Error(`Cannot convert timestamp to HL7 DTM: ${iso}`);
  }
  const [, y, m, d, hh, mm, ss, tzh, tzm] = match;
  return `${y}${m}${d}${hh}${mm}${ss}${tzh}${tzm}`;
}

export function isFullHl7Dtm(value: string): boolean {
  return /^\d{14}[+-]\d{4}$/.test(value);
}

export function addMinutesIso(iso: string, minutes: number): string {
  const date = new Date(iso);
  date.setMinutes(date.getMinutes() + minutes);
  const pad = (n: number) => String(n).padStart(2, '0');
  const offset = iso.slice(-6);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset}`;
}

export function memoryBytes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
