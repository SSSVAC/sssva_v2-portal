import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichBillWithLineItemDetails, fetchZohoCustomers, fetchZohoInvoices } from "./client";

describe("fetchZohoCustomers", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.ZOHO_BOOKS_BASE_URL = "https://www.zohoapis.com/books/v3";
    process.env.ZOHO_ORGANIZATION_ID = "org-123";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("respects the provided test limit when fetching customers", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/contacts?")) {
        if (new URL(url).searchParams.get("page") === "2") {
          return {
            ok: true,
            json: async () => ({
              contacts: []
            })
          } as Response;
        }

        return {
          ok: true,
          json: async () => ({
            contacts: [
              { contact_id: "1", contact_name: "Alpha" },
              { contact_id: "2", contact_name: "Beta" }
            ]
          })
        } as Response;
      }

      if (url.includes("/contacts/")) {
        return {
          ok: true,
          json: async () => ({
            contact: { contact_id: "1", contact_name: "Alpha" }
          })
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({})
      } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchZohoCustomers("token", 2);

    expect(result).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("falls back to the list record when a detail lookup returns null", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/contacts?")) {
        return {
          ok: true,
          json: async () => ({
            contacts: [{ contact_id: "42", contact_name: "Fallback" }]
          })
        } as Response;
      }

      if (url.includes("/contacts/")) {
        return {
          ok: false,
          status: 404,
          json: async () => ({})
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({})
      } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchZohoCustomers("token", 1);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ contact_id: "42", contact_name: "Fallback" });
  });

  it("retries customer detail requests when Zoho returns 429", async () => {
    let detailAttempts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/contacts?")) {
        return {
          ok: true,
          json: async () => ({
            contacts: [{ contact_id: "429", contact_name: "Rate Limited" }]
          })
        } as Response;
      }

      if (url.includes("/contacts/")) {
        detailAttempts += 1;

        if (detailAttempts === 1) {
          return {
            ok: false,
            status: 429,
            headers: new Headers({ "retry-after": "0" }),
            json: async () => ({})
          } as Response;
        }

        return {
          ok: true,
          json: async () => ({
            contact: { contact_id: "429", contact_name: "Rate Limited Detail" }
          })
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({})
      } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchZohoCustomers("token", 1);

    expect(detailAttempts).toBe(2);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ contact_id: "429", contact_name: "Rate Limited Detail" });
  });

  it("fetches additional contact pages until the requested limit is reached", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/contacts?")) {
        if (new URL(url).searchParams.get("page") === "2") {
          return {
            ok: true,
            json: async () => ({
              contacts: [
                { contact_id: "3", contact_name: "Gamma" },
                { contact_id: "4", contact_name: "Delta" }
              ],
              page_context: { has_more_page: false }
            })
          } as Response;
        }

        return {
          ok: true,
          json: async () => ({
            contacts: [
              { contact_id: "1", contact_name: "Alpha" },
              { contact_id: "2", contact_name: "Beta" }
            ],
            page_context: { has_more_page: true }
          })
        } as Response;
      }

      if (url.includes("/contacts/")) {
        return {
          ok: true,
          json: async () => ({
            contact: { contact_id: "1", contact_name: "Alpha" }
          })
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({})
      } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchZohoCustomers("token", 4);

    expect(result).toHaveLength(4);
  });
});

describe("fetchZohoInvoices", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.ZOHO_BOOKS_BASE_URL = "https://www.zohoapis.com/books/v3";
    process.env.ZOHO_ORGANIZATION_ID = "org-123";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("fetches invoice pages while Zoho reports more pages", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/invoices?")) {
        const page = new URL(url).searchParams.get("page");

        if (page === "1") {
          return {
            ok: true,
            json: async () => ({
              invoices: [{ invoice_id: "1" }, { invoice_id: "2" }],
              page_context: { has_more_page: true }
            })
          } as Response;
        }

        if (page === "2") {
          return {
            ok: true,
            json: async () => ({
              invoices: [{ invoice_id: "3" }],
              page_context: { has_more_page: false }
            })
          } as Response;
        }
      }

      return {
        ok: true,
        json: async () => ({})
      } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchZohoInvoices("token");

    expect(result).toEqual([{ invoice_id: "1" }, { invoice_id: "2" }, { invoice_id: "3" }]);
    // 2 list pages + 1 detail fetch per invoice, since none of the listed
    // invoices carry an item_name and the detail backfill fetches it.
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("backfills the line-item description for General invoices only", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/invoices?")) {
        return {
          ok: true,
          json: async () => ({
            invoices: [
              { invoice_id: "g1", customer_name: "General", item_name: "Mandala Pooja", total: 7600 },
              { invoice_id: "g2", customer_name: "General", item_name: "Mandala Pooja", total: 5589 },
              { invoice_id: "d1", customer_name: "Mr. Rajesh Lakshmi", item_name: "Mandala Pooja", total: 500 }
            ],
            page_context: { has_more_page: false }
          })
        } as Response;
      }

      if (url.includes("/invoices/g1")) {
        return {
          ok: true,
          json: async () => ({
            invoice: { invoice_id: "g1", total: 1, line_items: [{ name: "Mandala Pooja", description: "Mandala Pooja - balance collection" }] }
          })
        } as Response;
      }

      return { ok: true, json: async () => ({}) } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    // g2's description is already stored, so only g1 costs a detail call.
    const result = await fetchZohoInvoices("token", new Map(), new Map(), new Map([["g2", "Stored description"]]));

    expect(result).toEqual([
      expect.objectContaining({ invoice_id: "g1", total: 7600, item_description: "Mandala Pooja - balance collection" }),
      expect.objectContaining({ invoice_id: "g2", item_description: "Stored description" }),
      expect.not.objectContaining({ item_description: expect.anything() })
    ]);
    const detailCalls = fetchMock.mock.calls.filter(([input]) => !String(input).includes("/invoices?"));
    expect(detailCalls).toHaveLength(1);
    expect(String(detailCalls[0][0])).toContain("/invoices/g1");
  });
});

describe("enrichBillWithLineItemDetails", () => {
  it("takes the bill's own item name when Zoho sends one", () => {
    const bill = enrichBillWithLineItemDetails({ bill_id: "b1", item_name: "Granite pedestal" });

    expect(bill.item_name).toBe("Granite pedestal");
  });

  it("falls back to the first line item's name", () => {
    const bill = enrichBillWithLineItemDetails({
      bill_id: "b1",
      line_items: [{ name: "Granite pedestal", description: "3ft, polished" }]
    });

    expect(bill.item_name).toBe("Granite pedestal");
  });

  // Plenty of vendor bills put the detail in the description and leave the
  // name empty; without this the bills list shows the vendor and nothing else.
  it("falls back to the line item's description when it has no name", () => {
    const bill = enrichBillWithLineItemDetails({
      bill_id: "b1",
      line_items: [{ description: "Granite pedestal 3ft with polishing" }]
    });

    expect(bill.item_name).toBe("Granite pedestal 3ft with polishing");
  });

  it("leaves the item null when the bill carries neither", () => {
    const bill = enrichBillWithLineItemDetails({ bill_id: "b1", line_items: [{ rate: 100 }] });

    expect(bill.item_name).toBeNull();
  });

  it("ignores a blank name or description rather than storing whitespace", () => {
    const bill = enrichBillWithLineItemDetails({
      bill_id: "b1",
      line_items: [{ name: "   ", description: "  " }]
    });

    expect(bill.item_name).toBeNull();
  });
});
