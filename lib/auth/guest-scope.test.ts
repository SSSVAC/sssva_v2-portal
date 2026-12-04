import { describe, expect, it } from "vitest";
import {
  guestCanSeePeriodReport,
  guestCanSeeReport,
  guestCanSeeReportCategory,
  guestCanAccessPath,
  guestCanSeeReceipt,
  isShareablePath,
  receiptPath,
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
    // Both are shared one period at a time now, never as a whole page.
    expect(guestCanSeeReport("financial", "monthly-contributions")).toBe(false);
    expect(guestCanSeeReport("financial", "monthly-contributions-list")).toBe(false);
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
    expect(isShareablePath("/reports/financial/monthly-contributions?year=2026")).toBe(true);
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
    expect(reportScopePath("financial", "monthly-report", { month: "2026-11" })).toBe(november);
    expect(reportScopePath("financial", "monthly-report", {})).toBe("/reports/financial/monthly-report");
    expect(reportScopePath("financial", "monthly-report", { month: "../x" })).toBe("/reports/financial/monthly-report");
    // Other reports ignore the month, so their links keep matching.
    expect(reportScopePath("silai", "silai-fund", { month: "2026-11" })).toBe("/reports/silai/silai-fund");
  });

  it("opens only the linked month, and never for an unscoped guest code", () => {
    expect(guestCanSeePeriodReport(november, "financial", "monthly-report", { month: "2026-11" })).toBe(true);
    expect(guestCanSeePeriodReport(november, "financial", "monthly-report", { month: "2026-10" })).toBe(false);
    expect(guestCanSeePeriodReport(november, "financial", "monthly-report", {})).toBe(false);
    expect(guestCanSeePeriodReport(null, "financial", "monthly-report", { month: "2026-11" })).toBe(false);
    expect(guestCanSeePeriodReport("/reports/silai/silai-fund", "financial", "monthly-report", { month: "2026-11" })).toBe(
      false
    );
  });

  it("keeps the whole report closed to guests", () => {
    expect(guestCanSeeReport("financial", "monthly-report")).toBe(false);
    expect(guestCanAccessPath(november, "/reports/financial/monthly-report?month=2026-10")).toBe(false);
  });
});

describe("contributions share links", () => {
  const listNov = "/reports/financial/monthly-contributions-list?month=2026-11";
  const sheet2026 = "/reports/financial/monthly-contributions?year=2026";

  it("pins the contributions list to a month and the year sheet to a year", () => {
    expect(isShareablePath(listNov)).toBe(true);
    expect(isShareablePath(sheet2026)).toBe(true);
    // The bare pages, and the wrong kind of period, are refused.
    expect(isShareablePath("/reports/financial/monthly-contributions-list")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-contributions")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-contributions-list?year=2026")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-contributions?month=2026-11")).toBe(false);
    expect(isShareablePath("/reports/financial/monthly-contributions?year=26")).toBe(false);
  });

  it("opens only the linked month or year", () => {
    const list = ["financial", "monthly-contributions-list"] as const;
    expect(guestCanSeePeriodReport(listNov, ...list, { month: "2026-11" })).toBe(true);
    expect(guestCanSeePeriodReport(listNov, ...list, { month: "2026-10" })).toBe(false);
    expect(guestCanSeePeriodReport(null, ...list, { month: "2026-11" })).toBe(false);

    const sheet = ["financial", "monthly-contributions"] as const;
    expect(reportScopePath(...sheet, { year: "2026" })).toBe(sheet2026);
    expect(guestCanSeePeriodReport(sheet2026, ...sheet, { year: "2026" })).toBe(true);
    expect(guestCanSeePeriodReport(sheet2026, ...sheet, { year: "2025" })).toBe(false);
    expect(guestCanSeePeriodReport(sheet2026, ...sheet, {})).toBe(false);
  });
});

describe("receipt share links", () => {
  const id = "7638915000001185001";

  it("opens only the receipt the link was made for", () => {
    expect(guestCanSeeReceipt(receiptPath(id), id)).toBe(true);
    expect(guestCanSeeReceipt(receiptPath(id), "7638915000001186001")).toBe(false);
  });

  it("never opens a receipt for an unscoped guest code or another page's link", () => {
    expect(guestCanSeeReceipt(null, id)).toBe(false);
    expect(guestCanSeeReceipt("/reports/silai", id)).toBe(false);
    expect(guestCanSeeReceipt(`${receiptPath(id)}?x=1`, id)).toBe(false);
  });

  it("refuses ids that aren't plain Zoho ids", () => {
    expect(guestCanSeeReceipt("/receipts/../records", "../records")).toBe(false);
    expect(guestCanSeeReceipt("/receipts/", "")).toBe(false);
  });

  it("can be shared, but only in its exact shape", () => {
    expect(isShareablePath(receiptPath(id))).toBe(true);
    expect(isShareablePath("/receipts")).toBe(false);
    expect(isShareablePath("/receipts/abc")).toBe(false);
    expect(isShareablePath(`/receipts/${id}/edit`)).toBe(false);
    expect(isShareablePath(`/receipts/${id}?print=1`)).toBe(false);
    expect(isShareablePath(`//receipts/${id}`)).toBe(false);
  });
});
