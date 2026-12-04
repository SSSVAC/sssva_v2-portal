import { formatCurrency, formatDateOnly } from "@/lib/format";
import { whatsAppLink } from "@/lib/reports/contribution-message";
import { DONATION_ITEM_NAME } from "@/lib/reports/constants";

// How an item reads on a receipt the donor keeps, where Zoho's item name
// is bookkeeping wording. Exact (trimmed, case-blind) names only.
const RECEIPT_PURPOSE_LABELS = new Map<string, string>([[DONATION_ITEM_NAME.toLowerCase(), "Monthly Donations"]]);

/** "Donations and/or Sponsorships" -> "Monthly Donations"; anything else as is. */
export function receiptPurpose(purpose: string) {
  return RECEIPT_PURPOSE_LABELS.get(purpose.trim().toLowerCase()) ?? purpose;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen"
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number) {
  if (n < 20) return ONES[n];
  return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
}

function belowThousand(n: number) {
  const hundreds = Math.floor(n / 100);
  return [hundreds ? `${ONES[hundreds]} Hundred` : "", belowHundred(n % 100)].filter(Boolean).join(" ");
}

function wholeNumberInWords(n: number): string {
  if (n === 0) return "Zero";
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;

  return [
    crore ? `${wholeNumberInWords(crore)} Crore` : "",
    lakh ? `${belowHundred(lakh)} Lakh` : "",
    thousand ? `${belowHundred(thousand)} Thousand` : "",
    rest ? belowThousand(rest) : ""
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * "Rupees One Thousand One only", in the Indian system (lakh, crore), as a
 * handwritten receipt states it. Receipts are in whole rupees, so paise are
 * rounded off.
 */
export function amountInWords(amount: number) {
  return `Rupees ${wholeNumberInWords(Math.max(0, Math.round(amount)))} only`;
}

export type ReceiptMessageInput = {
  number: string | null;
  date: string | null;
  donor: string;
  purpose: string;
  total: number;
};

/** The WhatsApp message sent with a receipt link, in Tamil and English. */
export function buildReceiptMessage(receipt: ReceiptMessageInput, url: string) {
  return [
    "🙏 அருள்மிகு ஸ்ரீ சர்வ சக்தி விநாயகர் ஆலயம்",
    "நன்கொடை ரசீது / Donation receipt",
    "",
    `ரசீது எண் / Receipt: ${receipt.number ?? "—"}`,
    ...(receipt.date ? [`தேதி / Date: ${formatDateOnly(receipt.date)}`] : []),
    `பெயர் / Name: ${receipt.donor}`,
    `நோக்கம் / For: ${receiptPurpose(receipt.purpose)}`,
    `தொகை / Amount: ${formatCurrency(receipt.total)}`,
    "",
    "தங்கள் நன்கொடைக்கு நன்றி. / Thank you for your contribution.",
    `ரசீதைப் பார்க்க / View receipt: ${url}`
  ].join("\n");
}

/**
 * Opens the donor's own chat when their number is on file, otherwise
 * WhatsApp's contact picker with the message ready.
 */
export function receiptWhatsAppUrl(phone: string | null | undefined, message: string) {
  return whatsAppLink(phone, message) ?? `https://wa.me/?text=${encodeURIComponent(message)}`;
}
