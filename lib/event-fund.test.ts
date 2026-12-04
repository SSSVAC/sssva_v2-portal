import { describe, expect, it } from "vitest";
import { buildEventContributionRows, generalInvoiceNote, type EventFundCustomer, type EventFundInvoice } from "./event-fund";

const general: EventFundCustomer = {
  zoho_customer_id: "c-general",
  display_name: "General",
  phone: null,
  billing_address: null,
  customer_group: null,
  order_number: null,
  is_member: false
};

const member: EventFundCustomer = {
  zoho_customer_id: "c-1",
  display_name: "Mr. Rajesh Lakshmi",
  phone: "98400 00000",
  billing_address: "Kalaignar Nagar 1st Street",
  customer_group: "Kalaignar Nagar",
  order_number: null,
  is_member: true
};

function invoice(overrides: Partial<EventFundInvoice>): EventFundInvoice {
  return { customer_id: null, customer_name: null, date: "2026-11-03", total: 0, ...overrides };
}

describe("generalInvoiceNote", () => {
  it("drops a leading item name and capitalises", () => {
    expect(
      generalInvoiceNote(
        invoice({ item_name: "Mandala Pooja", item_description: "Mandala Pooja - balance collection" })
      )
    ).toBe("Balance collection");
  });

  it("also drops a year that follows the item name", () => {
    expect(
      generalInvoiceNote(
        invoice({ item_name: "Mandala Pooja", item_description: "Mandala Pooja 2026 - amounts received individually" })
      )
    ).toBe("Amounts received individually");
  });

  it("keeps a description that does not start with the item name", () => {
    expect(generalInvoiceNote(invoice({ item_name: "Mandala Pooja", item_description: "Hundi collection" }))).toBe(
      "Hundi collection"
    );
  });

  it("falls back to the receipt number, then to nothing", () => {
    expect(generalInvoiceNote(invoice({ invoice_number: "DR-000732" }))).toBe("Receipt DR-000732");
    expect(generalInvoiceNote(invoice({}))).toBeNull();
  });
});

describe("buildEventContributionRows", () => {
  it("lists each General invoice as its own row with a note", () => {
    const rows = buildEventContributionRows(
      [
        invoice({
          customer_id: "c-general",
          customer_name: "General",
          total: 7600,
          item_name: "Mandala Pooja",
          item_description: "Mandala Pooja - balance collection"
        }),
        invoice({
          customer_id: "c-general",
          customer_name: "General",
          total: 5589,
          item_name: "Mandala Pooja",
          item_description: "Mandala Pooja - 11 families, balance amount"
        }),
        invoice({ customer_id: "c-1", customer_name: "Mr. Rajesh Lakshmi", total: 500 }),
        invoice({ customer_id: "c-1", customer_name: "Mr. Rajesh Lakshmi", total: 500 })
      ],
      [general, member]
    );

    const generalRows = rows.filter((row) => row.donorName === "General");
    expect(generalRows.map((row) => [row.note, row.total])).toEqual([
      ["Balance collection", 7600],
      ["11 families, balance amount", 5589]
    ]);
    expect(generalRows.every((row) => row.phone === null && row.address === null)).toBe(true);

    // Named donors are still summed into one row per year.
    const memberRows = rows.filter((row) => row.donorName === "Mr. Rajesh Lakshmi");
    expect(memberRows).toHaveLength(1);
    expect(memberRows[0].total).toBe(1000);
    expect(memberRows[0].note).toBeUndefined();
  });

  it("recognises General by the customer record when the invoice has no name", () => {
    const rows = buildEventContributionRows(
      [invoice({ customer_id: "c-general", total: 100, invoice_number: "DR-1" })],
      [general]
    );
    expect(rows).toEqual([expect.objectContaining({ donorName: "General", note: "Receipt DR-1", total: 100 })]);
  });
});
