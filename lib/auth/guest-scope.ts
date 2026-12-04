import type { ReportCategory } from "@/lib/reports/types";

// What a guest pass is allowed to reach. This is the ONLY place that
// decides it — a guest request has no Supabase JWT, so its reads run through
// the service-role client (see lib/auth/viewer.ts), which bypasses row-level
// security. Nothing else stands between a guest and the database, so any
// page or route that a guest can reach must be listed here and must have
// been reviewed for what it exposes.
//
// Financial reports and Records are deliberately absent: they carry customer
// emails, phone numbers and billing addresses.
export const GUEST_REPORT_CATEGORIES: ReportCategory[] = ["silai", "events"];

export function guestCanSeeReportCategory(category: string) {
  return (GUEST_REPORT_CATEGORIES as string[]).includes(category);
}

/**
 * Reports inside a closed category that a share link may open as a whole
 * page, as "category/slug". Empty today: every financial report that can be
 * shared is shared one period at a time (below), so a link can't be used to
 * browse other months or years.
 *
 * Deliberately a list here rather than a flag on the report: this file is
 * the only thing standing between a guest and a service-role read, and a
 * report should not be able to open itself up from its own definition.
 */
export const GUEST_SHAREABLE_REPORTS: string[] = [];

export type SharePeriod = "month" | "year";

/**
 * Reports that may be shared one period at a time, as "category/slug" →
 * the period a link is pinned to.
 *
 * These are never open to a guest as a whole page: only a share link pinned
 * to `?month=YYYY-MM` (or `?year=YYYY`) opens one, and only for that period.
 * Each loader withholds every other period from a guest's props, so the
 * page's picker can't reveal more than the link was made for.
 *
 * - Monthly Report: donor and vendor names; no emails, phones or addresses.
 * - Monthly Contributions List: names and billing addresses, a deliberate
 *   decision — the list is meant to be passed around; no phones or emails.
 * - Monthly Fixed Contributions: a year sheet, so pinned to a year. A guest's
 *   copy drops phone numbers and areas (see its loader).
 */
export const GUEST_PERIOD_SHAREABLE_REPORTS: Record<string, SharePeriod> = {
  "financial/monthly-report": "month",
  "financial/monthly-contributions-list": "month",
  "financial/monthly-contributions": "year"
};

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_KEY = /^\d{4}$/;

export function isMonthKey(value: string | undefined | null): value is string {
  return typeof value === "string" && MONTH_KEY.test(value);
}

export function isYearKey(value: string | undefined | null): value is string {
  return typeof value === "string" && YEAR_KEY.test(value);
}

function isPeriodKey(period: SharePeriod, value: string | undefined | null): value is string {
  return period === "month" ? isMonthKey(value) : isYearKey(value);
}

/** The period a report's share links are pinned to, or null if it has none. */
export function sharePeriodOf(category: string, slug: string): SharePeriod | null {
  const key = `${category}/${slug}`;
  return Object.hasOwn(GUEST_PERIOD_SHAREABLE_REPORTS, key) ? GUEST_PERIOD_SHAREABLE_REPORTS[key] : null;
}

/**
 * The path a report page checks a guest's scope against. For a
 * period-scoped report it carries the period, so a link to November doesn't
 * open October; every other report is matched on its bare path as before.
 */
export function reportScopePath(
  category: string,
  slug: string,
  query: Record<string, string | undefined>
) {
  const path = `/reports/${category}/${slug}`;
  const period = sharePeriodOf(category, slug);
  if (!period) return path;

  const value = query[period];
  return isPeriodKey(period, value) ? `${path}?${period}=${value}` : path;
}

/**
 * Whether a guest may open a period-scoped report: only with a share link
 * pinned to exactly this period. An unscoped guest code never opens one.
 */
export function guestCanSeePeriodReport(
  scopePath: string | null,
  category: string,
  slug: string,
  query: Record<string, string | undefined>
) {
  const period = sharePeriodOf(category, slug);
  if (!scopePath || !period || !isPeriodKey(period, query[period])) return false;
  return scopePath === reportScopePath(category, slug, query);
}

/** Whether a guest may open one report. */
export function guestCanSeeReport(category: string, slug: string) {
  if (guestCanSeeReportCategory(category)) return true;

  return GUEST_SHAREABLE_REPORTS.includes(`${category}/${slug}`);
}

/**
 * One receipt, shared with the donor who gave it: `/receipts/<zoho invoice id>`.
 *
 * Opened only by a link made for exactly that receipt. An unscoped guest
 * code never opens one, because receipts are donor records and the ids are
 * close enough together to step through. The page shows the donor's name,
 * the purpose and the amount, and no phone, email or address.
 */
const RECEIPT_ID = /^\d{1,30}$/;
const RECEIPT_PATH = /^\/receipts\/(\d{1,30})$/;

export function isReceiptId(value: string | undefined | null): value is string {
  return typeof value === "string" && RECEIPT_ID.test(value);
}

export function receiptPath(id: string) {
  return `/receipts/${id}`;
}

export function guestCanSeeReceipt(scopePath: string | null, id: string) {
  return isReceiptId(id) && scopePath === receiptPath(id);
}

/** Where an unscoped guest lands, and where a blocked one is sent back to. */
export const GUEST_HOME = "/functions";

/**
 * A pass pinned to one page — a share link — may open only that page.
 *
 * `scopePath` null means the pass is a code covering the whole guest area,
 * which is the original behaviour and what every pass issued before share
 * links had. The check is exact rather than prefix-based on purpose: a link
 * to `/reports/silai` should not also open `/reports/silai/silai-fund`,
 * because the person sharing it picked the narrower page deliberately.
 */
export function guestCanAccessPath(scopePath: string | null, pathname: string) {
  if (!scopePath) return true;
  return scopePath === pathname;
}

/** Where a scoped guest belongs — their one page, or the guest home. */
export function guestLandingPath(scopePath: string | null) {
  return scopePath ?? GUEST_HOME;
}

// The pages a share link may point at. A link is only ever created from one
// of these pages, but the value arrives from a request body, so it is
// validated against this shape before being stored — otherwise a share link
// would be an open redirect into any path an admin could be tricked into
// posting.
const SHAREABLE_PATH = /^\/(functions(\/[a-z0-9-]+)?|reports\/(silai|events)(\/[a-z0-9-]+)?)$/;
const REPORT_PATH = /^\/reports\/([a-z0-9-]+)\/([a-z0-9-]+)$/;

const PERIOD_REPORT_PATH = /^\/reports\/([a-z0-9-]+)\/([a-z0-9-]+)\?(month|year)=([0-9-]+)$/;

export function isShareablePath(path: string) {
  if (SHAREABLE_PATH.test(path)) return true;
  if (RECEIPT_PATH.test(path)) return true;

  // A report shared one period at a time — only with its own kind of period
  // attached, and a well-formed one.
  const periodReport = PERIOD_REPORT_PATH.exec(path);
  if (periodReport) {
    const period = sharePeriodOf(periodReport[1], periodReport[2]);
    return period === periodReport[3] && isPeriodKey(period, periodReport[4]);
  }

  // A report outside those categories that has opted into sharing.
  const report = REPORT_PATH.exec(path);
  return report ? guestCanSeeReport(report[1], report[2]) : false;
}
