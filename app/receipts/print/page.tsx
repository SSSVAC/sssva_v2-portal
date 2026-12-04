import type { Metadata } from "next";
import { AppShell } from "@/components/shell/app-shell";
import { PageHeader } from "@/components/shell/page-header";
import { PrintReceiptButton } from "@/components/receipts/print-receipt-button";
import { ReceiptCard } from "@/components/receipts/receipt-card";
import { requireStaffViewer, viewerChrome } from "@/lib/auth/viewer";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import {
  isCancelled,
  receiptBatchRange,
  sortRegisterRows,
  toRegisterRow,
  type RegisterInvoice
} from "@/lib/reports/receipt-register";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Print receipts - SSSVA Portal" };

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

/**
 * Every valid receipt of a month or a year, one after another, to print or
 * save as one PDF. Staff only: it lists every donor. Void, draft and deleted
 * receipts are left out; the register accounts for those.
 */
export default async function PrintReceiptsPage({ searchParams }: PageProps) {
  // Auth first, before reading anything. Don't reorder.
  const viewer = await requireStaffViewer();
  const query = await searchParams;
  const range = receiptBatchRange(param(query.year), param(query.month));

  const { rows, error } = await fetchAllRows<RegisterInvoice>((from, to) =>
    viewer.supabase
      .from("zoho_invoices")
      .select(
        "zoho_invoice_id, customer_id, invoice_number, date, customer_name, item_name, item_description, total, balance, status, archived_at"
      )
      .gte("date", range.from)
      .lte("date", range.to)
      .order("zoho_invoice_id")
      .range(from, to)
      .returns<RegisterInvoice[]>()
  );
  if (error) throw error;

  const receipts = sortRegisterRows(rows.map(toRegisterRow)).filter((row) => !isCancelled(row.status));

  return (
    <AppShell
      viewer={viewerChrome(viewer)}
      crumbs={[
        { label: "Reports", href: "/reports" },
        { label: "Receipt Register", href: "/reports/financial/receipt-register" },
        { label: `Print receipts — ${range.label}` }
      ]}
    >
      <PageHeader
        title={`Receipts — ${range.label}`}
        description={`${receipts.length} receipt${receipts.length === 1 ? "" : "s"}, two to an A4 page. Choose “Save as PDF” in the print dialog for a file.`}
        actions={receipts.length > 0 ? <PrintReceiptButton /> : undefined}
      />

      {receipts.length > 0 ? (
        <div className="receipt-batch">
          {receipts.map((receipt) => (
            <ReceiptCard key={receipt.id} receipt={receipt} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <p>No receipts for {range.label}.</p>
        </div>
      )}
    </AppShell>
  );
}
