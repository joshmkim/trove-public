import { describe, expect, it } from "vitest";
import { storeDayRange, storeLocalDateStr, storeLocalHour } from "@/lib/storeTime";

describe("storeTime", () => {
  it("converts UTC to store-local date with offset -7", () => {
    // 2026-04-12 15:00 UTC → 2026-04-12 08:00 PDT
    expect(storeLocalDateStr("2026-04-12T15:00:00.000Z", -7)).toBe("2026-04-12");
  });

  it("extracts store-local hour", () => {
    expect(storeLocalHour("2026-04-12T15:00:00.000Z", -7)).toBe(8);
  });

  it("builds UTC range for a store-local day", () => {
    const [start, end] = storeDayRange("2026-04-12", -7);
    expect(start).toBe("2026-04-12T07:00:00.000Z");
    expect(end).toBe("2026-04-13T06:59:59.999Z");
  });
});
