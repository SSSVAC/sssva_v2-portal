import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { PageHeader } from "@/components/shell/page-header";
import { PrintReceiptButton } from "@/components/receipts/print-receipt-button";
import { ReceiptCard } from "@/components/receipts/receipt-card";
import { ReceiptShareButton } from "@/components/receipts/receipt-share-button";
import { ShareReceiptImageButton } from "@/components/receipts/share-receipt-image-button";
import { requireViewerForPath, viewerChrome } from "@/lib/auth/viewer";
import { guestCanSeeReceipt, isReceiptId, receiptPath } from "@/lib/auth/guest-scope";
import { isCancelled, toRegisterRow, type RegisterInvoice } from "@/lib/reports/receipt-register";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Donation receipt - SSSVA Portal" };

const RECEIPT_PRINT_ID = "receipt";

type PageProps = {
  params: Promise<{ id: string }>;
};

/**
 * One receipt, for the donor. Reached by staff from the Receipt Register,
 * or by a guest through a share link made for exactly this receipt (see
 * guestCanSeeReceipt) — never by an unscoped guest code.
 *
 * Shows the donor's name, the purpose and the amount: no phone, email or
 * address, so a forwarded link gives away nothing more than the receipt.
 */
export default async function ReceiptPage({ params }: PageProps) {
  // Auth first, before any lookup, so a valid id and a made-up one look
  // alike to someone without access. Don't reorder.
  const { id } = await params;
  const viewer = await requireViewerForPath(receiptPath(id));
  if (viewer.kind === "guest" && !guestCanSeeReceipt(viewer.scopePath, id)) notFound();
  if (!isReceiptId(id)) notFound();

  const { data } = await viewer.supabase
    .from("zoho_invoices")
    .select(
      "zoho_invoice_id, customer_id, invoice_number, date, customer_name, item_name, item_description, total, balance, status, archived_at"
    )
    .eq("zoho_invoice_id", id)
    .maybeSingle<RegisterInvoice>();
  if (!data) notFound();

  const receipt = toRegisterRow(data);
  // A guest only ever sees a finished receipt. Staff see every state, with
  // a note on anything that isn't a valid receipt.
  if (viewer.kind === "guest" && (receipt.status === "draft" || receipt.status === "deleted")) notFound();

  // The donor's phone opens their WhatsApp chat. Staff only: it is never
  // looked up, let alone sent, for a guest.
  let phone: string | null = null;
  if (viewer.kind === "staff" && data.customer_id) {
    const { data: customer } = await viewer.supabase
      .from("zoho_customers")
      .select("phone")
      .eq("zoho_customer_id", data.customer_id)
      .maybeSingle<{ phone: string | null }>();
    phone = customer?.phone ?? null;
  }

  const sendable = !isCancelled(receipt.status);

  return (
    <AppShell
      viewer={viewerChrome(viewer)}
      crumbs={
        viewer.kind === "staff"
          ? [
              { label: "Reports", href: "/reports" },
              { label: "Receipt Register", href: "/reports/financial/receipt-register" },
              { label: receipt.number ?? "Receipt" }
            ]
          : [{ label: "Donation receipt" }]
      }
    >
      <PageHeader
        title={`Donation receipt ${receipt.number ?? ""}`.trim()}
        description="நன்கொடை ரசீது"
        actions={
          <>
            {sendable && <ShareReceiptImageButton target={RECEIPT_PRINT_ID} number={receipt.number} phone={phone} />}
            {sendable && viewer.kind === "staff" && viewer.isAdmin && (
              <ReceiptShareButton
                id={receipt.id}
                phone={phone}
                label="Send link"
                receipt={{
                  number: receipt.number,
                  date: receipt.date,
                  donor: receipt.donor,
                  purpose: receipt.purpose,
                  total: receipt.total
                }}
              />
            )}
            <PrintReceiptButton />
          </>
        }
      />

      <ReceiptCard receipt={receipt} printId={RECEIPT_PRINT_ID} />
    </AppShell>
  );
}
