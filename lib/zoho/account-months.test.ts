import { describe, expect, it } from "vitest";
import { matchesZohoBalance, summarizeAccountMonths, type ZohoAccountLedger } from "./account-months";

const SYNCED_AT = "2026-12-26T00:00:00.000Z";

function ledger(overrides: Partial<ZohoAccountLedger> = {}): ZohoAccountLedger {
  return {
    accountId: "a1",
    accountName: "Axis Bank",
    currentBalance: 1250.3,
    transactions: [
      { transaction_date: "2026-02-03", transaction_type: "expense", debit_amount: "", credit_amount: 250 },
      { transaction_date: "2026-01-20", transaction_type: "customer_payment", debit_amount: 500.1, credit_amount: "" },
      { transaction_date: "2026-01-21", transaction_type: "customer_payment", debit_amount: 0.2, credit_amount: "" },
      { transaction_date: "2026-01-15", transaction_type: "opening_balance", debit_amount: 1000, credit_amount: "" }
    ],
    ...overrides
  };
}

describe("summarizeAccountMonths", () => {
  it("counts debits as money in, credits as money out, and keeps the opening entry apart", () => {
    expect(summarizeAccountMonths(ledger(), SYNCED_AT)).toEqual([
      expect.objectContaining({ month: "2026-01", net_change: 500.3, opening_entry: 1000 }),
      expect.objectContaining({ month: "2026-02", net_change: -250, opening_entry: 0 })
    ]);
  });

  it("refuses an entry it can't date rather than dropping its amount", () => {
    expect(() =>
      summarizeAccountMonths(ledger({ transactions: [{ debit_amount: 5, credit_amount: "" }] }), SYNCED_AT)
    ).toThrow(/without a date/);
  });
});

describe("matchesZohoBalance", () => {
  it("compares the months against Zoho's own balance", () => {
    const rows = summarizeAccountMonths(ledger(), SYNCED_AT);
    expect(matchesZohoBalance(ledger(), rows)).toBe(true);
    expect(matchesZohoBalance(ledger({ currentBalance: 1000 }), rows)).toBe(false);
  });
});
