import {
  MonthlyContributionsList,
  type ContributionListMonth
} from "@/components/monthly-contributions-list";
import type { ReportDefinition, ReportLoaderContext } from "@/lib/reports/types";
import { getAllCustomers, getLastNMonths } from "@/lib/reports/shared-queries";
import { DONATION_ITEM_NAME } from "@/lib/reports/constants";
import { isMonthKey } from "@/lib/auth/guest-scope";
import {
  buildContributionListRows,
  type ContributionInvoice,
  type ContributionListRow
} from "@/lib/reports/monthly-contributions";

type Props = {
  months: ContributionListMonth[];
  rows: ContributionListRow[];
  initialMonth?: string;
};

// A year of months is plenty for "who gave this month"; older ones are on
// the full Monthly Fixed Contributions sheet.
const MONTHS_SHOWN = 12;

function monthOption(key: string): ContributionListMonth & { short: string } {
  const [year, month] = key.split("-").map(Number);
  const label = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(
    new Date(year, month - 1, 1)
  );
  return { key, label, short: label };
}

function nextMonthStart(key: string) {
  const [year, month] = key.split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

// Carries billing addresses (no phones or emails). Share links open it one
// month at a time (GUEST_PERIOD_SHAREABLE_REPORTS in lib/auth/guest-scope.ts):
// a guest's props hold the linked month only, because the month picker
// filters client-side and would otherwise show every month in them.
async function loadMonthlyContributionsList({
  supabase,
  searchParams,
  isGuest
}: ReportLoaderContext): Promise<Props> {
  const guestMonth = isGuest && isMonthKey(searchParams.month) ? searchParams.month : null;
  if (isGuest && !guestMonth) return { months: [], rows: [] };

  const months = guestMonth
    ? [monthOption(guestMonth)]
    : getLastNMonths(MONTHS_SHOWN).map((month) => ({ ...month, short: month.label }));
  const rangeEnd = guestMonth ? nextMonthStart(guestMonth) : "9999-12-31";

  const [customers, { data: invoices }] = await Promise.all([
    getAllCustomers(supabase),
    supabase
      .from("zoho_invoices")
      .select("customer_id, customer_name, total, date")
      .is("archived_at", null)
      .ilike("item_name", `%${DONATION_ITEM_NAME}%`)
      .gte("date", `${months[0].key}-01`)
      .lt("date", rangeEnd)
      .returns<ContributionInvoice[]>()
  ]);

  return {
    months,
    rows: buildContributionListRows(customers, invoices ?? [], months),
    initialMonth: months.some((month) => month.key === searchParams.month)
      ? searchParams.month
      : undefined
  };
}

export const monthlyContributionsList: ReportDefinition<Props> = {
  slug: "monthly-contributions-list",
  category: "financial",
  title: "Monthly Contributions List",
  description: "Who contributed in a month — name, address and amount, laid out for a phone",
  summary: "Name, address & amount for one month",
  loader: loadMonthlyContributionsList,
  Component: MonthlyContributionsList
};
