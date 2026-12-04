import { formatCurrency, formatDateOnly } from "@/lib/format";
import { amountInWords, receiptPurpose } from "@/lib/reports/receipt-message";
import { isCancelled, REGISTER_STATUS_LABELS, type RegisterRow } from "@/lib/reports/receipt-register";

type ReceiptCardProps = {
  receipt: RegisterRow;
  /** Set on the single-receipt page, so the image share can find the card. */
  printId?: string;
};

/**
 * One donation receipt, as the donor sees it. Used by the receipt page and
 * by the batch print, so a printed receipt and a shared one look the same.
 * Name, purpose and amount only: no phone, email or address.
 */
export function ReceiptCard({ receipt, printId }: ReceiptCardProps) {
  const cancelled = isCancelled(receipt.status);
  const balance = Math.max(receipt.total - receipt.received, 0);

  return (
    <article className="receipt-card" data-print-id={printId}>
      <header className="receipt-head">
        <div className="receipt-blessing">அருள்மிகு ஸ்ரீ சர்வ சக்தி விநாயகர் துணை</div>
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
            {receiptPurpose(receipt.purpose)}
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
  );
}
