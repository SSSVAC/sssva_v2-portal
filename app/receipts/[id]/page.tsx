import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { PageHeader } from "@/components/shell/page-header";
import { PrintReceiptButton } from "@/components/receipts/print-receipt-button";
import { requireViewerForPath, viewerChrome } from "@/lib/auth/viewer";
import { guestCanSeeReceipt, isReceiptId, receiptPath } from "@/lib/auth/guest-scope";
import { formatCurrency, formatDateOnly } from "@/lib/format";
import { amountInWords } from "@/lib/reports/receipt-message";
import {
  isCancelled,
  REGISTER_STATUS_LABELS,
  toRegisterRow,
  type RegisterInvoice
} from "@/lib/reports/receipt-register";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Donation receipt - SSSVA Portal" };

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
    .select("zoho_invoice_id, invoice_number, date, customer_name, item_name, item_description, total, balance, status, archived_at")
    .eq("zoho_invoice_id", id)
    .maybeSingle<RegisterInvoice>();
  if (!data) notFound();

  const receipt = toRegisterRow(data);
  // A guest only ever sees a finished receipt. Staff see every state, with
  // a note on anything that isn't a valid receipt.
  if (viewer.kind === "guest" && (receipt.status === "draft" || receipt.status === "deleted")) notFound();

  const cancelled = isCancelled(receipt.status);
  const balance = Math.max(receipt.total - receipt.received, 0);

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
        actions={<PrintReceiptButton />}
      />

      <article className="receipt-card" data-print-id="receipt">
        <header className="receipt-head">
          <div className="receipt-blessing">உ · அருள்மிகு ஸ்ரீ சர்வ சக்தி விநாயகர் துணை</div>
          <div className="receipt-temple">அருள்மிகு ஸ்ரீ சர்வ சக்தி விநாயகர் ஆலயம்</div>
          <div className="receipt-temple-en">Arulmigu Sri Sarva Sakthi Vinayagar Aalayam</div>
          <div className="receipt-address">
            கல்லூரி சாலை, கலைஞர் நகர், சின்னகொளுத்துவாஞ்சேரி, அய்யப்பன்தாங்கல், சென்னை - 600 122
          </div>
          <div className="receipt-title">நன்கொடை ரசீது · Donation Receipt</div>
        </header>

        {cancelled && (
          <p className="receipt-cancelled" role="status">
            {REGISTER_STATUS_LABELS[receipt.status]}: this receipt is not valid.
          </p>
        )}

        <dl className="receipt-fields">
          <div>
            <dt>ரசீது எண் / Receipt No</dt>
            <dd>{receipt.number ?? "—"}</dd>
          </div>
          <div>
            <dt>தேதி / Date</dt>
            <dd>{receipt.date ? formatDateOnly(receipt.date) : "—"}</dd>
          </div>
          <div className="receipt-field-wide">
            <dt>பெயர் / Received from</dt>
            <dd>{receipt.donor}</dd>
          </div>
          <div className="receipt-field-wide">
            <dt>நோக்கம் / Purpose</dt>
            <dd>
              {receipt.purpose}
              {receipt.note && <span className="receipt-note">{receipt.note}</span>}
            </dd>
          </div>
        </dl>

        <div className="receipt-amount">
          <div className="receipt-amount-figure">{formatCurrency(receipt.total)}</div>
          <div className="receipt-amount-words">{amountInWords(receipt.total)}</div>
          {!cancelled && (
            <div className="receipt-amount-status">
              {balance > 0
                ? `Received ${formatCurrency(receipt.received)} · Balance ${formatCurrency(balance)}`
                : "முழுமையாக பெற்றுக்கொண்டோம் / Received in full"}
            </div>
          )}
        </div>

        <footer className="receipt-foot">
          அன்புடன் பெற்றுக்கொண்டோம். தங்கள் நன்கொடைக்கு நன்றி.
          <br />
          Received with thanks. This receipt was issued from the temple&apos;s accounts.
        </footer>
      </article>
    </AppShell>
  );
}
