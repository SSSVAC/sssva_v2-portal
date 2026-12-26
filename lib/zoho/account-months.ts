import type { Database } from "@/types/database";

export type AccountMonthInsert = Database["public"]["Tables"]["zoho_account_months"]["Insert"];

export type ZohoAccountLedger = {
  accountId: string;
  accountName: string;
  /** Zoho's own balance for the account, used to check the transactions add up. */
  currentBalance: number;
  transactions: Record<string, unknown>[];
};

function amount(value: unknown) {
  // Zoho sends "" for the side of an entry that doesn't apply.
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed)) throw new Error(`Unexpected Zoho amount: ${String(value)}`);
  return parsed;
}

const toPaise = (value: number) => Math.round(value * 100);

/**
 * One row per account per month that had a transaction: how much the balance
 * moved. For a bank or cash account a debit is money in, a credit money out.
 *
 * Zoho's opening balance entry is dated inside the account's first month but
 * is money that was already there, so it is kept apart from the movement.
 */
export function summarizeAccountMonths(ledger: ZohoAccountLedger, syncedAt: string): AccountMonthInsert[] {
  const byMonth = new Map<string, { net: number; opening: number }>();

  for (const transaction of ledger.transactions) {
    const date = transaction.transaction_date;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(date)) {
      throw new Error(`Zoho transaction without a date in account ${ledger.accountId}`);
    }

    const month = date.slice(0, 7);
    const entry = byMonth.get(month) ?? { net: 0, opening: 0 };
    const movement = toPaise(amount(transaction.debit_amount)) - toPaise(amount(transaction.credit_amount));
    if (transaction.transaction_type === "opening_balance") entry.opening += movement;
    else entry.net += movement;
    byMonth.set(month, entry);
  }

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, entry]) => ({
      account_id: ledger.accountId,
      account_name: ledger.accountName,
      month,
      net_change: entry.net / 100,
      opening_entry: entry.opening / 100,
      synced_at: syncedAt
    }));
}

/** Whether the summarised months add up to the balance Zoho reports. */
export function matchesZohoBalance(ledger: ZohoAccountLedger, rows: AccountMonthInsert[]) {
  const total = rows.reduce((sum, row) => sum + toPaise(row.net_change) + toPaise(row.opening_entry), 0);
  return total === toPaise(ledger.currentBalance);
}
