import { describe, expect, it } from "vitest";
import { buildMonthBalances, type AccountMonthRow } from "./account-balances";

function row(account: string, month: string, net: number | string, opening: number | string = 0): AccountMonthRow {
  return { account_id: account, account_name: account, month, net_change: net, opening_entry: opening };
}

const ROWS = [
  row("Bank", "2025-10", 500, 1000),
  row("Bank", "2025-12", -200),
  row("Cash", "2025-12", 200),
  row("Cash", "2026-01", "-50.10")
];
const MONTHS = ["2025-09", "2025-10", "2025-11", "2025-12", "2026-01"];

describe("buildMonthBalances", () => {
  const balances = buildMonthBalances(ROWS, MONTHS, "2026-01");

  it("has no balance for a month before the records begin", () => {
    expect(balances["2025-09"]).toBeUndefined();
    expect(buildMonthBalances([], MONTHS, "2026-01")).toEqual({});
  });

  it("starts the first month from Zoho's opening balance entry", () => {
    expect(balances["2025-10"]).toMatchObject({ opening: 1000, closing: 1500 });
  });

  it("carries the balance through a month with no transactions", () => {
    expect(balances["2025-11"]).toMatchObject({ opening: 1500, closing: 1500 });
  });

  it("leaves the total unchanged by a transfer between two accounts", () => {
    expect(balances["2025-12"]).toMatchObject({ opening: 1500, closing: 1500 });
    expect(balances["2025-12"].accounts).toEqual([
      { id: "Bank", name: "Bank", opening: 1500, closing: 1300 },
      { id: "Cash", name: "Cash", opening: 0, closing: 200 }
    ]);
  });

  it("opens each month at the previous month's closing, and marks the current one", () => {
    expect(balances["2026-01"]).toMatchObject({ opening: 1500, closing: 1449.9, inProgress: true });
    expect(balances["2025-12"].inProgress).toBe(false);
  });
});
