export type StoreConfig = {
  displayName: string;
  supportEmail: string;
  timezoneOffsetHours: number;
  /** Inclusive start hour (0–23) for sales charts and daily report. */
  operatingHourStart: number;
  /** Exclusive end hour (0–24) for sales charts and daily report. */
  operatingHourEnd: number;
  primaryVendorName: string;
};

/** Public subset safe to expose to the browser. */
export type PublicStoreConfig = Pick<StoreConfig, "displayName" | "supportEmail">;

export function getStoreConfigFromEnv(): StoreConfig {
  const offsetRaw = process.env.STORE_TIMEZONE_OFFSET_HOURS?.trim();
  const parsedOffset = offsetRaw ? Number.parseInt(offsetRaw, 10) : Number.NaN;

  const hourStartRaw = process.env.STORE_OPERATING_HOUR_START?.trim();
  const hourEndRaw = process.env.STORE_OPERATING_HOUR_END?.trim();
  const hourStart = hourStartRaw ? Number.parseInt(hourStartRaw, 10) : 7;
  const hourEnd = hourEndRaw ? Number.parseInt(hourEndRaw, 10) : 18;

  return {
    displayName: process.env.STORE_DISPLAY_NAME?.trim() || "My Store",
    supportEmail: process.env.STORE_SUPPORT_EMAIL?.trim() || "",
    timezoneOffsetHours: Number.isFinite(parsedOffset) ? parsedOffset : -7,
    operatingHourStart: Number.isFinite(hourStart) ? hourStart : 7,
    operatingHourEnd: Number.isFinite(hourEnd) ? hourEnd : 18,
    primaryVendorName: process.env.STORE_PRIMARY_VENDOR_NAME?.trim() || "",
  };
}

export function getPublicStoreConfig(): PublicStoreConfig {
  const config = getStoreConfigFromEnv();
  return {
    displayName: config.displayName,
    supportEmail: config.supportEmail,
  };
}

export function buildOutreachTemplate(vendorName: string, displayName: string): string {
  return `Hi ${vendorName},

We're interested in learning more about your products and pricing. Could you share current pricing and lead times?

Thank you,
${displayName}`;
}
