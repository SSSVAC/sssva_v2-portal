"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, MessageCircle } from "lucide-react";
import { useToast } from "@/components/toast";
import { buildReceiptMessage, receiptWhatsAppUrl, type ReceiptMessageInput } from "@/lib/reports/receipt-message";

type ReceiptShareButtonProps = {
  /** The Zoho invoice id: the receipt page is /receipts/<id>. */
  id: string;
  receipt: ReceiptMessageInput;
  /** The donor's phone from Zoho; without one WhatsApp asks who to send to. */
  phone?: string | null;
  /** Button text; the register's narrow column uses the default. */
  label?: string;
};

// A receipt is something the donor keeps, so the link outlives a report
// share's one month. It can still be revoked from Guest access.
function oneYearAhead() {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Sends a donor their receipt on WhatsApp. Creates a guest pass pinned to
 * this one receipt (see guestCanSeeReceipt), then opens WhatsApp with a
 * Tamil + English message carrying the link. Admin only, like every share
 * link: the API refuses anyone else.
 */
export function ReceiptShareButton({ id, receipt, phone, label = "WhatsApp" }: ReceiptShareButtonProps) {
  const { showToast } = useToast();
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    setCreating(true);
    try {
      const response = await fetch("/api/guest-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: `Receipt ${receipt.number ?? id} — ${receipt.donor}`,
          expiresOn: oneYearAhead(),
          scopePath: `/receipts/${id}`
        })
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 403) throw new Error("Only admins can create receipt links.");
      if (!response.ok) throw new Error(payload?.error ?? "Could not create the receipt link.");

      setMessage(buildReceiptMessage(receipt, `${window.location.origin}/s/${payload.code}`));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not create the receipt link.", "error");
    } finally {
      setCreating(false);
    }
  }

  function close() {
    setMessage(null);
    setCopied(false);
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-sm btn-secondary no-print"
        disabled={creating}
        onClick={() => void create()}
        aria-label={`Send receipt ${receipt.number ?? ""} on WhatsApp`.replace(/\s+/g, " ")}
        title="Send on WhatsApp"
      >
        <MessageCircle size={14} />
        {creating ? "…" : label}
      </button>

      {message && (
        <div className="modal-backdrop no-print" role="presentation" onClick={close}>
          <div
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Send receipt"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>Send receipt {receipt.number}</h3>
            <p className="muted" style={{ marginBottom: 12 }}>
              {phone
                ? "WhatsApp opens the donor's chat with this message."
                : "No phone number in Zoho for this donor: WhatsApp will ask who to send it to."}{" "}
              The link opens this receipt only, for a year. Revoke it any time from Guest access.
            </p>
            <pre className="receipt-message-preview">{message}</pre>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(message);
                    setCopied(true);
                  } catch {
                    showToast("Copy failed — select the message and copy it manually.", "error");
                  }
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? "Copied" : "Copy message"}
              </button>
              <a
                className="btn"
                href={receiptWhatsAppUrl(phone, message)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={close}
              >
                <ExternalLink size={15} />
                Open WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
