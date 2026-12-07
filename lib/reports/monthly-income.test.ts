import { describe, expect, it } from "vitest";
import { categorizeIncomeItemName } from "./monthly-income";

describe("categorizeIncomeItemName", () => {
  it("buckets the regular income items", () => {
    expect(categorizeIncomeItemName("Archanai")).toBe("archanai");
    expect(categorizeIncomeItemName("அர்ச்சனை")).toBe("archanai");
    expect(categorizeIncomeItemName("Abishegam")).toBe("abhishegam");
    expect(categorizeIncomeItemName("Donations and/or Sponsorships")).toBe("donations");
    expect(categorizeIncomeItemName("Others")).toBe("others");
  });

  it("counts the Special Function Fee on its own line", () => {
    expect(categorizeIncomeItemName("Special Function Fee")).toBe("specialFunction");
    expect(categorizeIncomeItemName("special function fee")).toBe("specialFunction");
  });

  it("does not count Varushabishegam as Abhishegam", () => {
    // The English name contains "abishegam"; the Tamil one does not, but
    // both are the annual festival, not the regular abhishegam fee.
    expect(categorizeIncomeItemName("Varushabishegam")).toBeNull();
    expect(categorizeIncomeItemName("varushabishegam")).toBeNull();
    expect(categorizeIncomeItemName("வருஷாபிஷேகம்")).toBeNull();
  });

  it("leaves everything else out", () => {
    expect(categorizeIncomeItemName("Mandala Pooja")).toBeNull();
    expect(categorizeIncomeItemName(null)).toBeNull();
  });
});
