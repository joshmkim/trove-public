import { getStoreConfigFromEnv } from "@/lib/storeConfig";

/** Store-local calendar date (YYYY-MM-DD) from a UTC ISO timestamp. */
export function storeLocalDateStr(utcIso: string, offsetHours?: number): string {
  const offset = offsetHours ?? getStoreConfigFromEnv().timezoneOffsetHours;
  const storeMs = new Date(utcIso).getTime() + offset * 3_600_000;
  return new Date(storeMs).toISOString().slice(0, 10);
}

/** UTC ISO range covering one store-local calendar day. */
export function storeDayRange(date: string, offsetHours?: number): [string, string] {
  const offset = offsetHours ?? getStoreConfigFromEnv().timezoneOffsetHours;
  const offsetMs = offset * 3_600_000;
  const startUtcMs = new Date(`${date}T00:00:00Z`).getTime() - offsetMs;
  const endUtcMs = new Date(`${date}T23:59:59.999Z`).getTime() - offsetMs;
  return [new Date(startUtcMs).toISOString(), new Date(endUtcMs).toISOString()];
}

/** Store-local hour (0–23) from a UTC ISO timestamp. */
export function storeLocalHour(utcIso: string, offsetHours?: number): number {
  const offset = offsetHours ?? getStoreConfigFromEnv().timezoneOffsetHours;
  return ((new Date(utcIso).getUTCHours() + 24 + offset) % 24);
}

export function getOperatingHours(): { start: number; end: number } {
  const config = getStoreConfigFromEnv();
  return {
    start: config.operatingHourStart,
    end: config.operatingHourEnd,
  };
}
