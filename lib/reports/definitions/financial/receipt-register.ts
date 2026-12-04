import { ReceiptRegister } from "@/components/receipt-register";
import type { ReportDefinition, ReportLoaderContext } from "@/lib/reports/types";
import { getAllCustomers } from "@/lib/reports/shared-queries";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import {
  sortRegisterRows,
  toRegisterRow,
  type RegisterInvoice,
  type RegisterRow
} from "@/lib/reports/receipt-register";

type Props = {
  rows: RegisterRow[];
  /** Admins get a WhatsApp button per receipt: it creates a share link. */
  canSend?: boolean;
  initialYear?: string;
  initialMonth?: string;
};

const REGISTER_COLUMNS =
  "zoho_invoice_id, customer_id, invoice_number, date, customer_name, item_name, item_description, total, balance, status, archived_at";

// Every receipt, in slices (see fetchAllRows). Archived receipts are
// included on purpose: the sync archives a receipt that has been deleted in
// Zoho, and a book of record has to show it.
async function fetchAllReceipts(supabase: ReportLoaderContext["supabase"]) {
  const { rows, error } = await fetchAllRows<RegisterInvoice>((from, to) =>
    supabase
      .from("zoho_invoices")
      .select(REGISTER_COLUMNS)
      .order("zoho_invoice_id")
      .range(from, to)
      .returns<RegisterInvoice[]>()
  );
  // A partial register would look complete; fail loudly instead.
  if (error) throw error;
  return rows;
}

// Staff only: not in the guest scope, and a guest gets nothing even if they
// somehow reach it. The register lists every donor by name.
async function loadReceiptRegister({ supabase, searchParams, isGuest, isAdmin }: ReportLoaderContext): Promise<Props> {
  if (isGuest) return { rows: [] };

  const [receipts, customers] = await Promise.all([fetchAllReceipts(supabase), getAllCustomers(supabase)]);
  const phoneById = new Map(customers.map((customer) => [customer.zoho_customer_id, customer.phone]));
  const year = searchParams.year;
  const month = searchParams.month;

  return {
    rows: sortRegisterRows(
      receipts.map((receipt) => ({
        ...toRegisterRow(receipt),
        phone: receipt.customer_id ? (phoneById.get(receipt.customer_id) ?? null) : null
      }))
    ),
    canSend: isAdmin === true,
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
