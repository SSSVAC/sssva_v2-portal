import { describe, expect, it, vi } from "vitest";
import { monthlyReport } from "./monthly-report";
import type { ReportLoaderContext } from "@/lib/reports/types";
import { getLastNMonths } from "@/lib/reports/shared-queries";

// Only the loader is under test, and vitest here doesn't compile JSX.
vi.mock("@/components/monthly-report", () => ({ MonthlyReport: () => null }));

const month = getLastNMonths(1)[0].key;

/** Serves one account month, and nothing from every other table. */
function fakeSupabase(tables: string[]) {
  return {
    from(table: string) {
      tables.push(table);
      let from = 0;
      const query: unknown = new Proxy(
        {},
        {
          get(_target, key) {
            if (key === "then") {
              const data =
                table === "zoho_account_months" && from === 0
                  ? [{ account_id: "a", account_name: "Bank", month, net_change: 40, opening_entry: 100 }]
                  : [];
              return (resolve: (value: unknown) => void) => resolve({ data, error: null });
            }
            return (...args: unknown[]) => {
              if (key === "range") from = Number(args[0]);
              return query;
            };
          }
        }
      );
      return query;
    }
  } as unknown as ReportLoaderContext["supabase"];
}

describe("Monthly Report balances", () => {
  it("are loaded for staff", async () => {
    const props = await monthlyReport.loader({ supabase: fakeSupabase([]), searchParams: {}, isGuest: false });
    expect(props.balances[month]).toMatchObject({ opening: 100, closing: 140 });
  });

  it("are never read or returned for a share link", async () => {
    const tables: string[] = [];
    const props = await monthlyReport.loader({ supabase: fakeSupabase(tables), searchParams: { month }, isGuest: true });
    expect(props.balances).toEqual({});
    expect(tables).not.toContain("zoho_account_months");
  });
});
