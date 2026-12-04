import { ReceiptRegister } from "@/components/receipt-register";
import type { ReportDefinition, ReportLoaderContext } from "@/lib/reports/types";
import {
  sortRegisterRows,
  toRegisterRow,
  type RegisterInvoice,
  type RegisterRow
} from "@/lib/reports/receipt-register";

type Props = {
  rows: RegisterRow[];
  initialYear?: string;
  initialMonth?: string;
};

// Supabase returns at most 1,000 rows a request; the register needs them all.
const PAGE_SIZE = 1000;

const REGISTER_COLUMNS =
  "zoho_invoice_id, invoice_number, date, customer_name, item_name, item_description, total, balance, status, archived_at";

// Archived receipts are included on purpose: the sync archives a receipt
// that has been deleted in Zoho, and a book of record has to show it.
async function fetchAllReceipts(supabase: ReportLoaderContext["supabase"]) {
  const receipts: RegisterInvoice[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("zoho_invoices")
      .select(REGISTER_COLUMNS)
      .order("zoho_invoice_id")
      .range(from, from + PAGE_SIZE - 1)
      .returns<RegisterInvoice[]>();
    if (error) throw error;
    receipts.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return receipts;
}

// Staff only: not in the guest scope, and a guest gets nothing even if they
// somehow reach it. The register lists every donor by name.
async function loadReceiptRegister({ supabase, searchParams, isGuest }: ReportLoaderContext): Promise<Props> {
  if (isGuest) return { rows: [] };

  const receipts = await fetchAllReceipts(supabase);
  const year = searchParams.year;
  const month = searchParams.month;

  return {
    rows: sortRegisterRows(receipts.map(toRegisterRow)),
    initialYear: year && (/^\d{4}$/.test(year) || year === "all") ? year : undefined,
    initialMonth: month && (/^(0[1-9]|1[0-2])$/.test(month) || month === "all") ? month : undefined
  };
}

export const receiptRegister: ReportDefinition<Props> = {
  slug: "receipt-register",
  category: "financial",
  title: "Receipt Register",
  description:
    "Every receipt in number order — donor, purpose, amount and status — with void, draft and deleted receipts accounted for",
  summary: "Book of record for all receipts",
  loader: loadReceiptRegister,
  Component: ReceiptRegister
};
