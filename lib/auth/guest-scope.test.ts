import { describe, expect, it } from "vitest";
import {
  guestCanSeeMonthReport,
  guestCanSeeReport,
  guestCanSeeReportCategory,
  guestCanAccessPath,
  isShareablePath,
  reportScopePath
} from "./guest-scope";

describe("what a guest may open", () => {
  it("keeps financial reports closed by default", () => {
    expect(guestCanSeeReportCategory("financial")).toBe(false);
    expect(guestCanSeeReport("financial", "monthly-report")).toBe(false);
    expect(guestCanSeeReport("financial", "member-monthly-donation")).toBe(false);
    expect(guestCanSeeReport("financial", "monthly-donors")).toBe(false);
  });

  it("opens the financial reports cleared for share links", () => {
    // Monthly Contributions drops phone and area for a guest — see
    // lib/reports/definitions/financial/monthly-contributions.ts.
    expect(guestCanSeeReport("financial", "monthly-contributions")).toBe(true);
    expect(guestCanSeeReport("financial", "monthly-contributions-list")).toBe(true);
  });

  it("still opens the categories that were always open", () => {
    expect(guestCanSeeReport("silai", "silai-fund")).toBe(true);
    expect(guestCanSeeReport("events", "ugadi")).toBe(true);
  });

  it("says no to a report that doesn't exist", () => {
    expect(guestCanSeeReport("financial", "made-up")).toBe(false);
    expect(guestCanSeeReport("made-up", "monthly-contributions")).toBe(false);
  });
});

describe("isShareablePath", () => {
  it("accepts the guest areas and the opted-in report", () => {
    expect(isShareablePath("/reports/silai/silai-fund")).toBe(true);
    expect(isShareablePath("/functions")).toBe(true);
    expect(isShareablePath("/reports/financial/monthly-contributions")).toBe(true);
  });

  it("refuses the financial reports that carry personal data", () => {
    expect(isShareablePath("/reports/financial/monthly-report")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-donors")).toBe(false);
  });

  it("refuses anything that isn't a page a pass may be pinned to", () => {
    expect(isShareablePath("/records")).toBe(false);
    expect(isShareablePath("/settings")).toBe(false);
    expect(isShareablePath("https://example.com")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-contributions/../../records")).toBe(false);
  });
});

describe("guestCanAccessPath", () => {
  it("pins a share link to its one page", () => {
    const pass = "/reports/financial/monthly-contributions";

    expect(guestCanAccessPath(pass, pass)).toBe(true);
    expect(guestCanAccessPath(pass, "/reports/financial/monthly-report")).toBe(false);
    expect(guestCanAccessPath(pass, "/records")).toBe(false);
  });
});

describe("month-scoped share links", () => {
  const november = "/reports/financial/monthly-report?month=2026-11";

  it("shares the Monthly Report only with a month attached", () => {
    expect(isShareablePath(november)).toBe(true);
    expect(isShareablePath("/reports/financial/monthly-report")).toBe(false);
  });

  it("refuses malformed months and other reports", () => {
    expect(isShareablePath("/reports/financial/monthly-report?month=2026-13")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-report?month=2026-1")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-report?month=2026-11&x=1")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-donors?month=2026-11")).toBe(false);
    expect(isShareablePath("/reports/silai/silai-fund?month=2026-11")).toBe(false);
  });

  it("checks the page against its path with the month", () => {
    expect(reportScopePath("financial", "monthly-report", "2026-11")).toBe(november);
    expect(reportScopePath("financial", "monthly-report", undefined)).toBe("/reports/financial/monthly-report");
    expect(reportScopePath("financial", "monthly-report", "../x")).toBe("/reports/financial/monthly-report");
    // Other reports ignore the month, so their links keep matching.
    expect(reportScopePath("silai", "silai-fund", "2026-11")).toBe("/reports/silai/silai-fund");
  });

  it("opens only the linked month, and never for an unscoped guest code", () => {
    expect(guestCanSeeMonthReport(november, "financial", "monthly-report", "2026-11")).toBe(true);
    expect(guestCanSeeMonthReport(november, "financial", "monthly-report", "2026-10")).toBe(false);
    expect(guestCanSeeMonthReport(november, "financial", "monthly-report", undefined)).toBe(false);
    expect(guestCanSeeMonthReport(null, "financial", "monthly-report", "2026-11")).toBe(false);
    expect(guestCanSeeMonthReport("/reports/silai/silai-fund", "financial", "monthly-report", "2026-11")).toBe(
      false
    );
  });

  it("keeps the whole report closed to guests", () => {
    expect(guestCanSeeReport("financial", "monthly-report")).toBe(false);
    expect(guestCanAccessPath(november, "/reports/financial/monthly-report?month=2026-10")).toBe(false);
  });
});
