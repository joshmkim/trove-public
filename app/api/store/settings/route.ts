import { NextResponse } from "next/server";
import { getStoreConfigFromEnv } from "@/lib/storeConfig";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = getStoreConfigFromEnv();
  return NextResponse.json({
    displayName: config.displayName,
    supportEmail: config.supportEmail,
    primaryVendorName: config.primaryVendorName,
    timezoneOffsetHours: config.timezoneOffsetHours,
    operatingHourStart: config.operatingHourStart,
    operatingHourEnd: config.operatingHourEnd,
  });
}
