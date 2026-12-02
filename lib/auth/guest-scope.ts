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
 * Reports inside a closed category that a share link may still open, as
 * "category/slug".
 *
 * A report belongs here only when what a guest receives carries no personal
 * data. Monthly Fixed Contributions is financial, but a guest's copy has no
 * phone numbers and no areas in it — its loader drops them before the props
 * are built (see lib/reports/definitions/financial/monthly-contributions.ts),
 * so the reason the category is closed doesn't apply to it.
 *
 * Deliberately a list here rather than a flag on the report: this file is
 * the only thing standing between a guest and a service-role read, and a
 * report should not be able to open itself up from its own definition.
 */
export const GUEST_SHAREABLE_REPORTS = [
  "financial/monthly-contributions",
  // Carries each contributor's billing address, a deliberate decision: the
  // list is meant to be passed around, and it has no phone numbers or emails.
  "financial/monthly-contributions-list"
];

/**
 * Reports that may be shared one month at a time, as "category/slug".
 *
 * Unlike the lists above these are never open to a guest as a whole page:
 * only a share link pinned to `?month=YYYY-MM` opens one, and only for that
 * month. The loader withholds every other month from a guest's props (see
 * lib/reports/definitions/financial/monthly-report.ts), so the month picker
 * can't reveal more than the link was made for. Monthly Report carries donor
 * and vendor names but no emails, phone numbers or addresses.
 */
export const GUEST_MONTH_SHAREABLE_REPORTS = ["financial/monthly-report"];

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: string | undefined | null): value is string {
  return typeof value === "string" && MONTH_KEY.test(value);
}

export function isMonthScopedReport(category: string, slug: string) {
  return GUEST_MONTH_SHAREABLE_REPORTS.includes(`${category}/${slug}`);
}

/**
 * The path a report page checks a guest's scope against. For a month-scoped
 * report it carries the month, so a link to November doesn't open October;
 * every other report is matched on its bare path as before.
 */
export function reportScopePath(category: string, slug: string, month?: string | null) {
  const path = `/reports/${category}/${slug}`;
  return isMonthScopedReport(category, slug) && isMonthKey(month) ? `${path}?month=${month}` : path;
}

/**
 * Whether a guest may open a month-scoped report: only with a share link
 * pinned to exactly this month. An unscoped guest code never opens one.
 */
export function guestCanSeeMonthReport(
  scopePath: string | null,
  category: string,
  slug: string,
  month: string | undefined
) {
  if (!scopePath || !isMonthScopedReport(category, slug) || !isMonthKey(month)) return false;
  return scopePath === reportScopePath(category, slug, month);
}

/** Whether a guest may open one report. */
export function guestCanSeeReport(category: string, slug: string) {
  if (guestCanSeeReportCategory(category)) return true;

  return GUEST_SHAREABLE_REPORTS.includes(`${category}/${slug}`);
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

const MONTH_REPORT_PATH = /^\/reports\/([a-z0-9-]+)\/([a-z0-9-]+)\?month=(\d{4}-(?:0[1-9]|1[0-2]))$/;

export function isShareablePath(path: string) {
  if (SHAREABLE_PATH.test(path)) return true;

  // A report shared one month at a time — only with its month attached.
  const monthReport = MONTH_REPORT_PATH.exec(path);
  if (monthReport) return isMonthScopedReport(monthReport[1], monthReport[2]);

  // A report outside those categories that has opted into sharing.
  const report = REPORT_PATH.exec(path);
  return report ? guestCanSeeReport(report[1], report[2]) : false;
}
