import {
  MonthlyContributionsList,
  type ContributionListMonth
} from "@/components/monthly-contributions-list";
import type { ReportDefinition, ReportLoaderContext } from "@/lib/reports/types";
import { getAllCustomers, getLastNMonths } from "@/lib/reports/shared-queries";
import { DONATION_ITEM_NAME } from "@/lib/reports/constants";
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

// Carries billing addresses, so it is staff-only: it is deliberately not in
// GUEST_SHAREABLE_REPORTS (lib/auth/guest-scope.ts), and the financial
// category is closed to guests.
async function loadMonthlyContributionsList({
  supabase,
  searchParams
}: ReportLoaderContext): Promise<Props> {
  const months = getLastNMonths(MONTHS_SHOWN).map((month) => ({
    ...month,
    short: month.label
  }));

  const [customers, { data: invoices }] = await Promise.all([
    getAllCustomers(supabase),
    supabase
      .from("zoho_invoices")
      .select("customer_id, customer_name, total, date")
      .is("archived_at", null)
      .ilike("item_name", `%${DONATION_ITEM_NAME}%`)
      .gte("date", `${months[0].key}-01`)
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
