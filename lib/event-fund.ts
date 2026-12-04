import type { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import type { EventBillRow, EventContributionRow, EventExpenseRow } from "@/components/event-fund-report";
import { fetchBillPayments, type BillPaymentRow } from "@/lib/reports/bill-payments";
import { isGeneralCustomerName } from "@/lib/reports/constants";

type CustomerRow = Database["public"]["Tables"]["zoho_customers"]["Row"];

export type EventFundCustomer = Pick<
  CustomerRow,
  "zoho_customer_id" | "display_name" | "phone" | "billing_address" | "customer_group" | "order_number" | "is_member"
>;

export type EventFundInvoice = {
  customer_id: string | null;
  customer_name: string | null;
  date: string | null;
  total: number;
  invoice_number?: string | null;
  item_name?: string | null;
  /** First line item's description; synced for "General" invoices only. */
  item_description?: string | null;
};

export type EventFundExpense = {
  id: string;
  description: string | null;
  date: string | null;
  total: number;
};

export type EventFundBill = {
  id: string;
  zoho_bill_id: string;
  bill_number: string | null;
  vendor_name: string | null;
  item_name: string | null;
  date: string | null;
  total: number;
  balance: number;
};

function yearOf(date: string | null) {
  return date ? date.slice(0, 4) : "Unknown";
}

/**
 * What a "General" invoice was for, from its line-item description. Zoho
 * descriptions often repeat the item ("Mandala Pooja - 11 families, ..."),
 * so a leading "<item name> - " is dropped. Falls back to the receipt
 * number when there is no description.
 */
export function generalInvoiceNote(invoice: EventFundInvoice): string | null {
  let text = invoice.item_description?.trim() ?? "";
  const itemName = invoice.item_name?.trim();
  if (text && itemName && text.toLowerCase().startsWith(itemName.toLowerCase())) {
    // "Mandala Pooja 2026 - …" → "…": drop the year that often follows the item name too.
    const rest = text.slice(itemName.length).replace(/^\s*(?:\d{4}\b)?\s*[-–—:]?\s*/, "");
    if (rest) text = rest;
  }
  if (text) return text.charAt(0).toUpperCase() + text.slice(1);
  return invoice.invoice_number ? `Receipt ${invoice.invoice_number}` : null;
}

function isGeneralInvoice(invoice: EventFundInvoice, customerById: Map<string, EventFundCustomer>) {
  if (isGeneralCustomerName(invoice.customer_name)) return true;
  const customer = invoice.customer_id ? customerById.get(invoice.customer_id) : undefined;
  return isGeneralCustomerName(customer?.display_name);
}

// One row per (customer, year) — multiple contribution invoices from the
// same customer in the same year are summed (id-then-name matched, same
// pattern as app/reports/page.tsx's buildMemberRows, to avoid a shared
// display_name double-counting an amount already attributed by id).
// Members with no contribution in a given year still get a row
// (total: 0) for every year that has any data at all, so the "show all
// members" toggle in EventFundReport can reveal who hasn't paid that year.
export function buildEventContributionRows(
  invoices: EventFundInvoice[],
  customers: EventFundCustomer[]
): EventContributionRow[] {
  const customerById = new Map<string, EventFundCustomer>();
  const customerByName = new Map<string, EventFundCustomer>();

  customers.forEach((customer) => {
    customerById.set(customer.zoho_customer_id, customer);
    customerByName.set(customer.display_name.trim().toLowerCase(), customer);
  });

  const years = new Set<string>();
  invoices.forEach((invoice) => years.add(yearOf(invoice.date)));

  const rows: EventContributionRow[] = [];

  years.forEach((year) => {
    const yearInvoices = invoices.filter((invoice) => yearOf(invoice.date) === year);

    const totalsById = new Map<string, number>();
    const nameById = new Map<string, string>();
    const totalsByName = new Map<string, number>();

    const seenCustomerIds = new Set<string>();

    yearInvoices.forEach((invoice) => {
      const amount = Number(invoice.total ?? 0);

      // "General" is not one donor but pooled collections, so each of its
      // invoices is its own row, labelled with what the amount was.
      if (isGeneralInvoice(invoice, customerById)) {
        const customer = invoice.customer_id ? customerById.get(invoice.customer_id) : undefined;
        if (customer) seenCustomerIds.add(customer.zoho_customer_id);
        rows.push({
          year,
          donorName: invoice.customer_name ?? customer?.display_name ?? "General",
          note: generalInvoiceNote(invoice),
          phone: null,
          address: null,
          group: customer?.customer_group ?? null,
          isMember: false,
          total: amount
        });
        return;
      }

      if (invoice.customer_id) {
        totalsById.set(invoice.customer_id, (totalsById.get(invoice.customer_id) ?? 0) + amount);
        if (invoice.customer_name && !nameById.has(invoice.customer_id)) {
          nameById.set(invoice.customer_id, invoice.customer_name);
        }
      } else if (invoice.customer_name) {
        const key = invoice.customer_name.trim().toLowerCase();
        totalsByName.set(key, (totalsByName.get(key) ?? 0) + amount);
      }
    });

    totalsById.forEach((total, customerId) => {
      const customer = customerById.get(customerId);
      seenCustomerIds.add(customerId);
      rows.push({
        year,
        donorName: nameById.get(customerId) ?? customer?.display_name ?? null,
        phone: customer?.phone ?? null,
        address: customer?.billing_address ?? null,
        group: customer?.customer_group ?? null,
        isMember: customer?.is_member ?? false,
        total
      });
    });

    totalsByName.forEach((total, nameKey) => {
      const customer = customerByName.get(nameKey);
      if (customer && seenCustomerIds.has(customer.zoho_customer_id)) return;
      if (customer) seenCustomerIds.add(customer.zoho_customer_id);
      rows.push({
        year,
        donorName: customer?.display_name ?? nameKey,
        phone: customer?.phone ?? null,
        address: customer?.billing_address ?? null,
        group: customer?.customer_group ?? null,
        isMember: customer?.is_member ?? false,
        total
      });
    });

    customers.forEach((customer) => {
      if (customer.is_member && !seenCustomerIds.has(customer.zoho_customer_id)) {
        rows.push({
          year,
          donorName: customer.display_name,
          phone: customer.phone,
          address: customer.billing_address,
          group: customer.customer_group,
          isMember: true,
          total: 0
        });
      }
    });
  });

  return rows;
}

export function buildEventExpenseRows(expenses: EventFundExpense[]): EventExpenseRow[] {
  return expenses.map((expense) => ({
    id: expense.id,
    itemName: expense.description,
    date: expense.date,
    year: yearOf(expense.date),
    total: Number(expense.total ?? 0)
  }));
}

export function buildEventBillRows(
  bills: EventFundBill[],
  paymentsByBill: Map<string, BillPaymentRow[]> = new Map()
): EventBillRow[] {
  return bills.map((bill) => ({
    id: bill.id,
    number: bill.bill_number,
    vendorName: bill.vendor_name,
    itemName: bill.item_name,
    date: bill.date,
    year: yearOf(bill.date),
    total: Number(bill.total ?? 0),
    balance: Number(bill.balance ?? 0),
    payments: paymentsByBill.get(bill.zoho_bill_id) ?? []
  }));
}

export type EventFundReportData = {
  contributionRows: EventContributionRow[];
  expenseRows: EventExpenseRow[];
  billRows: EventBillRow[];
};

// Shared fetch+build for the year-filterable event reports (Ugadi,
// Varushabishegam, Marghazhi Poojai, ...): income is matched by invoice
// item_name (contains, case-insensitive — mirrors FUND_ITEM_NAMES in
// app/reports/page.tsx), expenses/bills by exact account_name.
export async function fetchEventFundReportData(
  supabase: Awaited<ReturnType<typeof createClient>>,
  config: { incomeItemNames: string[]; expenseAccountNames: string[] }
): Promise<EventFundReportData> {
  const invoiceFilter = config.incomeItemNames.map((name) => `item_name.ilike.%${name}%`).join(",");
  const fetchInvoices = (columns: string) =>
    supabase.from("zoho_invoices").select(columns).is("archived_at", null).or(invoiceFilter).returns<EventFundInvoice[]>();

  const [invoiceResult, { data: expenses }, { data: bills }, { data: customers }] = await Promise.all([
    fetchInvoices("customer_id, customer_name, date, total, invoice_number, item_name, item_description"),
    supabase
      .from("zoho_expenses")
      .select("id, description, date, total")
      .is("archived_at", null)
      .in("account_name", config.expenseAccountNames)
      .order("date", { ascending: false })
      .returns<EventFundExpense[]>(),
    supabase
      .from("zoho_bills")
      .select("id, zoho_bill_id, bill_number, vendor_name, item_name, date, total, balance")
      .is("archived_at", null)
      .in("account_name", config.expenseAccountNames)
      .order("date", { ascending: false })
      .returns<EventFundBill[]>(),
    supabase
      .from("zoho_customers")
      .select("zoho_customer_id, display_name, phone, billing_address, customer_group, order_number, is_member")
      .is("archived_at", null)
      .returns<EventFundCustomer[]>()
  ]);

  // item_description comes with supabase/update-invoice-description.sql;
  // until that has been run, fall back to the columns that already exist.
  const invoices = invoiceResult.error
    ? (await fetchInvoices("customer_id, customer_name, date, total, invoice_number, item_name")).data
    : invoiceResult.data;

  const paymentsByBill = await fetchBillPayments(
    supabase,
    (bills ?? []).map((bill) => bill.zoho_bill_id)
  );

  return {
    contributionRows: buildEventContributionRows(invoices ?? [], customers ?? []),
    expenseRows: buildEventExpenseRows(expenses ?? []),
    billRows: buildEventBillRows(bills ?? [], paymentsByBill)
  };
}

// Picks the year to preselect from the URL's `?year=` param, falling back
// to undefined (component then defaults to the most recent year) when the
// param is missing or doesn't match any year actually present in the data.
export function pickInitialEventYear(data: EventFundReportData, requestedYear: string | undefined): string | undefined {
  if (!requestedYear) return undefined;

  const years = new Set<string>();
  data.contributionRows.forEach((row) => years.add(row.year));
  data.expenseRows.forEach((row) => years.add(row.year));
  data.billRows.forEach((row) => years.add(row.year));

  return years.has(requestedYear) ? requestedYear : undefined;
}
