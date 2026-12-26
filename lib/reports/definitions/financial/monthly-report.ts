import {
  MonthlyReport,
  type MonthlyIncomeRow,
  type MonthlyExpenseRow,
  type MonthlyBillRow
} from "@/components/monthly-report";
import type { DonationMonth } from "@/components/monthly-donations-report";
import type { ReportDefinition, ReportLoaderContext } from "@/lib/reports/types";
import { getLastNMonths } from "@/lib/reports/shared-queries";
import {
  DONATION_ITEM_NAME,
  ARCHANAI_ITEM_NAMES,
  ABHISHEGAM_ITEM_NAMES,
  OTHERS_ITEM_NAMES,
  SPECIAL_FUNCTION_ITEM_NAMES,
  MONTHLY_REPORT_MONTHS_SHOWN,
  MONTHLY_REPORT_EXCLUDED_ACCOUNTS
} from "@/lib/reports/constants";
import type { Database } from "@/types/database";
import { fetchBillPayments } from "@/lib/reports/bill-payments";
import { buildMonthBalances, fetchAccountMonths, type MonthBalance } from "@/lib/reports/account-balances";
import { isMonthKey } from "@/lib/auth/guest-scope";
import { categorizeIncomeItemName } from "@/lib/reports/monthly-income";

function monthEntry(key: string): DonationMonth {
  const [year, month] = key.split("-").map(Number);
  const label = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(
    new Date(year, month - 1, 1)
  );
  return { key, label };
}

function nextMonthStart(key: string) {
  const [year, month] = key.split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

type InvoiceRow = Database["public"]["Tables"]["zoho_invoices"]["Row"];
type ExpenseRow = Database["public"]["Tables"]["zoho_expenses"]["Row"];
type BillRow = Database["public"]["Tables"]["zoho_bills"]["Row"];
type MonthlyIncomeInvoice = Pick<InvoiceRow, "date" | "total" | "item_name" | "customer_name">;
type MonthlyExpenseSource = Pick<ExpenseRow, "id" | "description" | "account_name" | "date" | "total">;
type MonthlyBillSource = Pick<
  BillRow,
  | "id"
  | "zoho_bill_id"
  | "bill_number"
  | "vendor_name"
  | "item_name"
  | "account_name"
  | "date"
  | "total"
  | "balance"
>;

type Props = {
  months: DonationMonth[];
  incomeRows: MonthlyIncomeRow[];
  expenseRows: MonthlyExpenseRow[];
  billRows: MonthlyBillRow[];
  balances: Record<string, MonthBalance>;
  initialMonth?: string;
};

async function loadMonthlyReport({ supabase, searchParams, isGuest }: ReportLoaderContext): Promise<Props> {
  // A guest only ever arrives on a share link pinned to one month (the page
  // has already checked the month against the link), so their props hold
  // that month and nothing else — the picker can't reveal other months
  // because their rows never leave the server.
  const guestMonth = isGuest && isMonthKey(searchParams.month) ? searchParams.month : null;
  if (isGuest && !guestMonth) {
    return { months: [], incomeRows: [], expenseRows: [], billRows: [], balances: {} };
  }

  const months = guestMonth ? [monthEntry(guestMonth)] : getLastNMonths(MONTHLY_REPORT_MONTHS_SHOWN);
  const initialMonth = months.some((month) => month.key === searchParams.month) ? searchParams.month : undefined;
  const rangeStart = `${months[0].key}-01`;
  // Staff see everything from the first month shown onward; a guest's range
  // is closed at the end of their month.
  const rangeEnd = guestMonth ? nextMonthStart(guestMonth) : "9999-12-31";
  const incomeItemNamePatterns = [DONATION_ITEM_NAME, ...ARCHANAI_ITEM_NAMES, ...ABHISHEGAM_ITEM_NAMES,
    ...SPECIAL_FUNCTION_ITEM_NAMES,
    ...OTHERS_ITEM_NAMES
  ];

  const [{ data: incomeInvoices }, { data: expenses }, { data: bills }, accountMonths] = await Promise.all([
    supabase
      .from("zoho_invoices")
      .select("date, total, item_name, customer_name")
      .is("archived_at", null)
      .gte("date", rangeStart)
      .lt("date", rangeEnd)
      .or(incomeItemNamePatterns.map((name) => `item_name.ilike.%${name}%`).join(","))
      .returns<MonthlyIncomeInvoice[]>(),
    supabase
      .from("zoho_expenses")
      .select("id, description, account_name, date, total")
      .is("archived_at", null)
      .gte("date", rangeStart)
      .lt("date", rangeEnd)
      .order("date", { ascending: false })
      .returns<MonthlyExpenseSource[]>(),
    supabase
      .from("zoho_bills")
      .select("id, zoho_bill_id, bill_number, vendor_name, account_name, item_name, date, total, balance")
      .is("archived_at", null)
      .gte("date", rangeStart)
      .lt("date", rangeEnd)
      .order("date", { ascending: false })
      .returns<MonthlyBillSource[]>(),
    // What the temple holds, and in whose account, is for signed-in staff:
    // it never reaches the props of a share link.
    isGuest ? Promise.resolve([]) : fetchAccountMonths(supabase)
  ]);

  const incomeRows = (incomeInvoices ?? []).reduce<MonthlyIncomeRow[]>((rows, invoice) => {
    const category = categorizeIncomeItemName(invoice.item_name);
    if (category && invoice.date) {
      rows.push({ date: invoice.date, total: Number(invoice.total ?? 0), category, customerName: invoice.customer_name });
    }
    return rows;
  }, []);

  const expenseRows: MonthlyExpenseRow[] = (expenses ?? [])
    .filter((expense) => !MONTHLY_REPORT_EXCLUDED_ACCOUNTS.includes(expense.account_name ?? ""))
    .map((expense) => ({
      id: expense.id,
      itemName: expense.description,
      accountName: expense.account_name,
      date: expense.date,
      total: Number(expense.total ?? 0)
    }));

  const visibleBills = (bills ?? []).filter(
    (bill) => !MONTHLY_REPORT_EXCLUDED_ACCOUNTS.includes(bill.account_name ?? "")
  );
  const paymentsByBill = await fetchBillPayments(
    supabase,
    visibleBills.map((bill) => bill.zoho_bill_id)
  );

  const billRows: MonthlyBillRow[] = visibleBills.map((bill) => ({
    id: bill.id,
    number: bill.bill_number,
    vendorName: bill.vendor_name,
    itemName: bill.item_name,
    accountName: bill.account_name,
    date: bill.date,
    total: Number(bill.total ?? 0),
    balance: Number(bill.balance ?? 0),
    payments: paymentsByBill.get(bill.zoho_bill_id) ?? []
  }));

  const balances = buildMonthBalances(
    accountMonths,
    months.map((month) => month.key),
    getLastNMonths(1)[0].key
  );

  return { months, incomeRows, expenseRows, billRows, balances, initialMonth };
}

export const monthlyReport: ReportDefinition<Props> = {
  slug: "monthly-report",
  category: "financial",
  title: "Monthly Report",
  description: "Donations (including Archanai and Abhishegam), expenses & bills for a selected month",
  summary: "Donations, expenses & bills by month",
  loader: loadMonthlyReport,
  Component: MonthlyReport
};
