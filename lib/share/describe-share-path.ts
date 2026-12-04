import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORY_META, getReport } from "@/lib/reports/registry";
import type { ReportCategory } from "@/lib/reports/types";
import type { SharePreview } from "@/lib/share/link-preview";
import { TEMPLE_NAME } from "@/lib/branding";

// Deliberately separate from lib/share/link-preview.ts. This half reaches
// into the report registry, which imports the report components — pulling
// that into the pure preview helpers would drag .tsx files into any test
// that imports them, which vitest can't parse under `jsx: preserve`.

/**
 * A human-readable name for the page a share link opens.
 *
 * Only the title and description are exposed — never any figure from the
 * report. Anyone seeing the preview already holds the link, so this reveals
 * nothing they couldn't get by following it, but a preview card is copied
 * into group chats far more widely than the link is deliberately shared.
 */
export async function describeSharePath(path: string): Promise<SharePreview | null> {
  if (path === "/functions") {
    return {
      title: "Function arrangements",
      description: "What each function needs, who has committed to it, and what it has cost so far."
    };
  }

  if (path === "/reports") {
    return { title: "Reports", description: "Temple reports, view only." };
  }

  const functionMatch = /^\/functions\/([a-z0-9-]+)$/.exec(path);
  if (functionMatch) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("event_functions")
      .select("title, subtitle, description")
      .eq("slug", functionMatch[1])
      .maybeSingle();

    if (!data) return null;
    return {
      title: data.title,
      description: data.subtitle ?? data.description ?? "Function arrangements, view only."
    };
  }

  // A receipt link names the receipt number only: no donor, no amount, so a
  // forwarded preview card says nothing about who gave what.
  const receiptMatch = /^\/receipts\/(\d{1,30})$/.exec(path);
  if (receiptMatch) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("zoho_invoices")
      .select("invoice_number")
      .eq("zoho_invoice_id", receiptMatch[1])
      .maybeSingle();

    if (!data) return null;
    return {
      title: `Donation receipt ${data.invoice_number ?? ""}`.trim(),
      description: TEMPLE_NAME
    };
  }

  // A month-scoped link names its month, so a group chat can tell apart
  // the cards for November's and December's reports.
  const monthReportMatch = /^\/reports\/([a-z]+)\/([a-z0-9-]+)\?month=(\d{4})-(\d{2})$/.exec(path);
  if (monthReportMatch) {
    const definition = getReport(monthReportMatch[1], monthReportMatch[2]);
    if (!definition) return null;
    const month = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(
      new Date(Number(monthReportMatch[3]), Number(monthReportMatch[4]) - 1, 1)
    );
    return { title: `${definition.title} (${month})`, description: definition.description };
  }

  const yearReportMatch = /^\/reports\/([a-z]+)\/([a-z0-9-]+)\?year=(\d{4})$/.exec(path);
  if (yearReportMatch) {
    const definition = getReport(yearReportMatch[1], yearReportMatch[2]);
    if (!definition) return null;
    return { title: `${definition.title} (${yearReportMatch[3]})`, description: definition.description };
  }

  const reportMatch = /^\/reports\/([a-z]+)\/([a-z0-9-]+)$/.exec(path);
  if (reportMatch) {
    const definition = getReport(reportMatch[1], reportMatch[2]);
    if (!definition) return null;
    return { title: definition.title, description: definition.description };
  }

  const categoryMatch = /^\/reports\/([a-z]+)$/.exec(path);
  if (categoryMatch) {
    const meta = CATEGORY_META[categoryMatch[1] as ReportCategory];
    if (!meta) return null;
    return { title: meta.label, description: meta.description };
  }

  return null;
}

