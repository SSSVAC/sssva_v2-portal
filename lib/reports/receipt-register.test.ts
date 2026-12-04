import { describe, expect, it } from "vitest";
import {
  checkNumbering,
  formatReceiptNumber,
  receiptBatchRange,
  receiptSequence,
  registerStatus,
  sortRegisterRows,
  summariseRegister,
  toRanges,
  toRegisterRow,
  type RegisterInvoice
} from "./receipt-register";

function invoice(overrides: Partial<RegisterInvoice>): RegisterInvoice {
  return {
    zoho_invoice_id: overrides.invoice_number ?? "id",
    invoice_number: null,
    date: "2026-12-04",
    customer_name: "General",
    item_name: "Abishegam",
    item_description: null,
    total: 100,
    balance: 0,
    status: "paid",
    archived_at: null,
    ...overrides
  };
}

describe("receiptSequence", () => {
  it("reads the running number", () => {
    expect(receiptSequence("DR-000767")).toBe(767);
    expect(receiptSequence(" DR-000001 ")).toBe(1);
    expect(receiptSequence(null)).toBeNull();
    expect(receiptSequence("misc")).toBeNull();
  });

  it("formats it back", () => {
    expect(formatReceiptNumber(767)).toBe("DR-000767");
  });
});

describe("registerStatus", () => {
  it("marks receipts deleted in Zoho first", () => {
    expect(registerStatus({ status: "paid", archived_at: "2026-12-04", total: 200, balance: 0 })).toBe("deleted");
  });

  it("reads void and draft from Zoho", () => {
    expect(registerStatus({ status: "void", archived_at: null, total: 200, balance: 200 })).toBe("void");
    expect(registerStatus({ status: "draft", archived_at: null, total: 0, balance: 0 })).toBe("draft");
  });

  it("works out paid, part paid and unpaid from the balance", () => {
    expect(registerStatus({ status: "paid", archived_at: null, total: 200, balance: 0 })).toBe("paid");
    expect(registerStatus({ status: "partially_paid", archived_at: null, total: 200, balance: 50 })).toBe("partial");
    expect(registerStatus({ status: "sent", archived_at: null, total: 200, balance: 200 })).toBe("unpaid");
  });
});

describe("toRegisterRow", () => {
  it("keeps a line description that says more than the item", () => {
    const row = toRegisterRow(
      invoice({ invoice_number: "DR-000765", item_name: "Mandala Pooja", item_description: "Amounts received individually" })
    );
    expect(row.note).toBe("Amounts received individually");
    expect(row.sequence).toBe(765);
  });

  it("drops the item's default wording", () => {
    const row = toRegisterRow(
      invoice({ item_name: "Mandala Pooja", item_description: "Mandala Pooja - standard amount Rs. 200" })
    );
    expect(row.note).toBeNull();
  });

  it("counts nothing as received on a cancelled receipt", () => {
    expect(toRegisterRow(invoice({ status: "void", total: 300, balance: 0 })).received).toBe(0);
    expect(toRegisterRow(invoice({ total: 300, balance: 100, status: "partially_paid" })).received).toBe(200);
  });
});

describe("summariseRegister", () => {
  it("totals receipts that count and groups them by purpose", () => {
    const rows = [
      invoice({ invoice_number: "DR-000767", item_name: "Abishegam", total: 200 }),
      invoice({ invoice_number: "DR-000757", item_name: "Abishegam", total: 20 }),
      invoice({ invoice_number: "DR-000768", item_name: "Special Function Fee", total: 100 }),
      invoice({ invoice_number: "DR-000770", item_name: "Archanai", total: 50, balance: 50, status: "sent" }),
      invoice({ invoice_number: "DR-000691", total: 200, archived_at: "2026-12-03" }),
      invoice({ invoice_number: "DR-000721", total: 0, status: "draft" })
    ].map(toRegisterRow);

    expect(summariseRegister(rows)).toEqual({
      count: 4,
      amount: 370,
      received: 320,
      outstanding: 50,
      cancelled: 2,
      byPurpose: [
        { purpose: "Abishegam", count: 2, amount: 220 },
        { purpose: "Special Function Fee", count: 1, amount: 100 },
        { purpose: "Archanai", count: 1, amount: 50 }
      ]
    });
  });
});

describe("checkNumbering", () => {
  it("accounts for every number from first to last", () => {
    const rows = [
      invoice({ invoice_number: "DR-000005" }),
      invoice({ invoice_number: "DR-000001" }),
      invoice({ invoice_number: "DR-000002", archived_at: "2026-12-03" }),
      invoice({ invoice_number: "DR-000006", status: "void" }),
      invoice({ invoice_number: "DR-000009", status: "draft" })
    ].map(toRegisterRow);

    const check = checkNumbering(rows);
    expect(check.first).toBe(1);
    expect(check.last).toBe(9);
    expect(check.missing).toEqual([3, 4, 7, 8]);
    expect(check.deleted.map((row) => row.number)).toEqual(["DR-000002"]);
    expect(check.voided.map((row) => row.number)).toEqual(["DR-000006"]);
    expect(check.drafts.map((row) => row.number)).toEqual(["DR-000009"]);
  });

  it("handles an empty register", () => {
    expect(checkNumbering([])).toEqual({ first: null, last: null, missing: [], deleted: [], voided: [], drafts: [] });
  });
});

describe("toRanges and sortRegisterRows", () => {
  it("collapses runs of numbers", () => {
    expect(toRanges([3, 4, 7, 8, 9, 12])).toEqual([
      [3, 4],
      [7, 9],
      [12, 12]
    ]);
  });

  it("orders by receipt number, unnumbered last", () => {
    const rows = [
      invoice({ invoice_number: "DR-000767", zoho_invoice_id: "a" }),
      invoice({ invoice_number: null, zoho_invoice_id: "b" }),
      invoice({ invoice_number: "DR-000765", zoho_invoice_id: "c" })
    ].map(toRegisterRow);
    expect(sortRegisterRows(rows).map((row) => row.id)).toEqual(["c", "a", "b"]);
  });
});

describe("receiptBatchRange", () => {
  const today = new Date(2026, 11, 4);

  it("covers one month, to its last day", () => {
    expect(receiptBatchRange("2026", "02", today)).toEqual({ from: "2026-02-01", to: "2026-02-28", label: "Feb 2026" });
    expect(receiptBatchRange("2028", "02", today).to).toBe("2028-02-29");
    expect(receiptBatchRange("2026", "12", today).to).toBe("2026-12-31");
  });

  it("covers a whole year for 'all' or no month", () => {
    expect(receiptBatchRange("2025", "all", today)).toEqual({ from: "2025-01-01", to: "2025-12-31", label: "2025" });
    expect(receiptBatchRange("2025", undefined, today).label).toBe("2025");
  });

  it("falls back to the current month for anything malformed", () => {
    expect(receiptBatchRange(undefined, undefined, today).label).toBe("Dec 2026");
    expect(receiptBatchRange("all", "05", today).label).toBe("Dec 2026");
    expect(receiptBatchRange("20x6'", "05", today).label).toBe("Dec 2026");
    expect(receiptBatchRange("2026", "13", today).label).toBe("2026");
  });
});
