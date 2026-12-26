import type { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

type Client = Awaited<ReturnType<typeof createClient>>;

export type AccountMonthRow = {
  account_id: string;
  account_name: string;
  month: string;
  net_change: number | string;
  opening_entry: number | string;
};

export type AccountBalance = { id: string; name: string; opening: number; closing: number };

/** Money in the bank and cash accounts at the two ends of one month. */
export type MonthBalance = {
  opening: number;
  closing: number;
  /** The month isn't over, so `closing` is the balance as of the last sync. */
  inProgress: boolean;
  accounts: AccountBalance[];
};

const toPaise = (value: number | string) => Math.round(Number(value) * 100);

/**
 * Opening and closing balance for each month asked for, keyed by month.
 * Months before the first Zoho transaction are left out: there is no record
 * of what was held then, which is different from holding ₹0.
 *
 * Summed in paise so carrying a balance across many months can't drift.
 */
export function buildMonthBalances(
  rows: AccountMonthRow[],
  monthKeys: string[],
  currentMonth: string
): Record<string, MonthBalance> {
  if (rows.length === 0) return {};
  const firstMonth = rows.reduce((first, row) => (row.month < first ? row.month : first), rows[0].month);
  const result: Record<string, MonthBalance> = {};

  for (const month of monthKeys) {
    if (month < firstMonth) continue;

    const accounts = new Map<string, AccountBalance>();
    for (const row of rows) {
      if (row.month > month) continue;
      const account = accounts.get(row.account_id) ?? {
        id: row.account_id,
        name: row.account_name,
        opening: 0,
        closing: 0
      };
      const net = toPaise(row.net_change);
      const openingEntry = toPaise(row.opening_entry);
      account.opening += openingEntry + (row.month < month ? net : 0);
      account.closing += openingEntry + net;
      accounts.set(row.account_id, account);
    }

    const all = Array.from(accounts.values());
    result[month] = {
      opening: all.reduce((sum, account) => sum + account.opening, 0) / 100,
      closing: all.reduce((sum, account) => sum + account.closing, 0) / 100,
      inProgress: month >= currentMonth,
      accounts: all
        // An account empty at both ends of the month has nothing to say.
        .filter((account) => account.opening !== 0 || account.closing !== 0)
        .map((account) => ({ ...account, opening: account.opening / 100, closing: account.closing / 100 }))
        .sort((a, b) => a.name.localeCompare(b.name))
    };
  }

  return result;
}

/**
 * Every stored account month, or none if they can't all be read — a partial
 * read would produce a wrong balance, and no balance is better than that.
 * Also none until supabase/update-account-balances.sql has been run.
 */
export async function fetchAccountMonths(supabase: Client): Promise<AccountMonthRow[]> {
  const { rows, error } = await fetchAllRows<AccountMonthRow>((from, to) =>
    supabase
      .from("zoho_account_months")
      .select("account_id, account_name, month, net_change, opening_entry")
      .order("month", { ascending: true })
      .order("account_id", { ascending: true })
      .range(from, to)
      .returns<AccountMonthRow[]>()
  );

  if (error) {
    console.warn("[reports] Bank and cash balances unavailable", error.message);
    return [];
  }
  return rows;
}
