/**
 * Receipt Register: every receipt (Zoho invoice) in number order, as a book
 * of record. Receipts that were voided, left as drafts or deleted in Zoho
 * stay in the register, marked, and out of the totals, so the numbering can
 * be accounted for end to end.
 */

export type RegisterInvoice = {
  zoho_invoice_id: string;
  customer_id?: string | null;
  invoice_number: string | null;
  date: string | null;
  customer_name: string | null;
  item_name: string | null;
  item_description: string | null;
  total: number | null;
  balance: number | null;
  status: string | null;
  /** Set by the sync when the receipt is no longer in Zoho (deleted there). */
  archived_at: string | null;
};

export type RegisterStatus = "paid" | "partial" | "unpaid" | "void" | "draft" | "deleted";

export const REGISTER_STATUS_LABELS: Record<RegisterStatus, string> = {
  paid: "Paid",
  partial: "Part paid",
  unpaid: "Unpaid",
  void: "Void",
  draft: "Draft",
  deleted: "Deleted in Zoho"
};

export type RegisterRow = {
  id: string;
  number: string | null;
  /** The running number in "DR-000767" (767), or null if it has none. */
  sequence: number | null;
  date: string | null;
  donor: string;
  purpose: string;
  /** What the receipt's line says it was for, when it says more than the item. */
  note: string | null;
  total: number;
  received: number;
  status: RegisterStatus;
  /** The donor's phone from Zoho, for the WhatsApp button. Staff only. */
  phone?: string | null;
};

/** Void, draft and deleted receipts: kept in the register, left out of the totals. */
export function isCancelled(status: RegisterStatus) {
  return status === "void" || status === "draft" || status === "deleted";
}

export function receiptSequence(number: string | null): number | null {
  const match = number?.trim().match(/^([A-Za-z]+-?)(\d+)$/);
  return match ? Number(match[2]) : null;
}

export function registerStatus(invoice: Pick<RegisterInvoice, "status" | "archived_at" | "total" | "balance">): RegisterStatus {
  if (invoice.archived_at) return "deleted";
  const status = (invoice.status ?? "").toLowerCase();
  if (status === "void") return "void";
  if (status === "draft") return "draft";

  const total = Number(invoice.total ?? 0);
  const balance = Number(invoice.balance ?? 0);
  if (balance <= 0) return "paid";
  if (balance < total) return "partial";
  return "unpaid";
}

/**
 * The line description, unless it only repeats the item's default wording
 * ("Mandala Pooja - standard amount Rs. 200") — then it adds nothing.
 */
function registerNote(itemName: string | null, description: string | null) {
  const text = description?.trim();
  if (!text) return null;
  if (itemName && text.toLowerCase() === itemName.trim().toLowerCase()) return null;
  if (/standard amount/i.test(text)) return null;
  return text;
}

export function toRegisterRow(invoice: RegisterInvoice): RegisterRow {
  const status = registerStatus(invoice);
  const total = Number(invoice.total ?? 0);
  const balance = Number(invoice.balance ?? 0);

  return {
    id: invoice.zoho_invoice_id,
    number: invoice.invoice_number,
    sequence: receiptSequence(invoice.invoice_number),
    date: invoice.date,
    donor: invoice.customer_name?.trim() || "—",
    purpose: invoice.item_name?.trim() || "—",
    note: registerNote(invoice.item_name, invoice.item_description),
    total,
    received: isCancelled(status) ? 0 : Math.max(total - balance, 0),
    status
  };
}

/** Register order: by receipt number, then date for anything without one. */
export function sortRegisterRows(rows: RegisterRow[]) {
  return [...rows].sort((a, b) => {
    if (a.sequence !== null && b.sequence !== null) return a.sequence - b.sequence;
    if (a.sequence !== null) return -1;
    if (b.sequence !== null) return 1;
    return (a.date ?? "").localeCompare(b.date ?? "");
  });
}

export type PurposeTotal = { purpose: string; count: number; amount: number };

export type RegisterSummary = {
  /** Receipts that count: not void, draft or deleted. */
  count: number;
  amount: number;
  received: number;
  outstanding: number;
  cancelled: number;
  byPurpose: PurposeTotal[];
};

export function summariseRegister(rows: RegisterRow[]): RegisterSummary {
  const purposes = new Map<string, PurposeTotal>();
  let count = 0;
  let amount = 0;
  let received = 0;
  let cancelled = 0;

  rows.forEach((row) => {
    if (isCancelled(row.status)) {
      cancelled += 1;
      return;
    }
    count += 1;
    amount += row.total;
    received += row.received;
    const entry = purposes.get(row.purpose) ?? { purpose: row.purpose, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += row.total;
    purposes.set(row.purpose, entry);
  });

  return {
    count,
    amount,
    received,
    outstanding: amount - received,
    cancelled,
    byPurpose: [...purposes.values()].sort((a, b) => b.amount - a.amount || a.purpose.localeCompare(b.purpose))
  };
}

export type NumberingCheck = {
  first: number | null;
  last: number | null;
  /** Numbers in the range the portal has never seen — deleted before a sync picked them up. */
  missing: number[];
  deleted: RegisterRow[];
  voided: RegisterRow[];
  drafts: RegisterRow[];
};

/**
 * Accounts for every number from the first receipt to the last. Run over the
 * whole register, not one month: numbers are given out when a receipt is
 * entered, not by its date, so a month's receipts aren't a run of numbers.
 */
export function checkNumbering(rows: RegisterRow[]): NumberingCheck {
  const seen = new Set<number>();
  rows.forEach((row) => {
    if (row.sequence !== null) seen.add(row.sequence);
  });
  const numbers = [...seen].sort((a, b) => a - b);
  const first = numbers[0] ?? null;
  const last = numbers[numbers.length - 1] ?? null;

  const missing: number[] = [];
  if (first !== null && last !== null) {
    for (let n = first; n <= last; n += 1) {
      if (!seen.has(n)) missing.push(n);
    }
  }

  const ordered = sortRegisterRows(rows);
  return {
    first,
    last,
    missing,
    deleted: ordered.filter((row) => row.status === "deleted"),
    voided: ordered.filter((row) => row.status === "void"),
    drafts: ordered.filter((row) => row.status === "draft")
  };
}

/** [721, 722, 723, 740] → [[721, 723], [740, 740]], for "DR-000721 – DR-000723". */
export function toRanges(numbers: number[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  [...numbers]
    .sort((a, b) => a - b)
    .forEach((n) => {
      const current = ranges[ranges.length - 1];
      if (current && n === current[1] + 1) current[1] = n;
      else ranges.push([n, n]);
    });
  return ranges;
}

/** 767 → "DR-000767", in the same width as the receipts it sits among. */
export function formatReceiptNumber(sequence: number, prefix = "DR-", width = 6) {
  return `${prefix}${String(sequence).padStart(width, "0")}`;
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The dates a batch of printed receipts covers: one month, or a whole year
 * when month is "all" or missing. Anything malformed falls back to the
 * current month rather than an unbounded query.
 */
export function receiptBatchRange(year: string | undefined, month: string | undefined, today = new Date()) {
  if (!year || !/^\d{4}$/.test(year)) {
    year = String(today.getFullYear());
    month = String(today.getMonth() + 1).padStart(2, "0");
  }
  if (month && /^(0[1-9]|1[0-2])$/.test(month)) {
    const lastDay = new Date(Number(year), Number(month), 0).getDate();
    return {
      from: `${year}-${month}-01`,
      to: `${year}-${month}-${String(lastDay).padStart(2, "0")}`,
      label: `${MONTH_LABELS[Number(month) - 1]} ${year}`
    };
  }
  return { from: `${year}-01-01`, to: `${year}-12-31`, label: year };
}
