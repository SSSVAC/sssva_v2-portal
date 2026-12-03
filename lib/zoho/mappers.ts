import type { Database, Json } from "@/types/database";

type CustomerInsert = Database["public"]["Tables"]["zoho_customers"]["Insert"];
type InvoiceInsert = Database["public"]["Tables"]["zoho_invoices"]["Insert"];
type ExpenseInsert = Database["public"]["Tables"]["zoho_expenses"]["Insert"];
type BillInsert = Database["public"]["Tables"]["zoho_bills"]["Insert"];
type BillPaymentInsert = Database["public"]["Tables"]["zoho_bill_payments"]["Insert"];

/** Stand-in for a Zoho contact with no name at all, so display_name (NOT NULL) always has a value. */
export const UNNAMED_CUSTOMER = "Unnamed customer";

export function mapZohoCustomer(raw: Record<string, unknown>): CustomerInsert {

  // console.log("[zoho][mapCustomer]", {
  //   raw
  // });

  const contactId = requiredString(raw, "contact_id");
  const contactName = optionalString(raw, "contact_name") ?? UNNAMED_CUSTOMER;
  const billingAddressResult = getBillingAddress(raw);
  const isActive = getCustomerIsActive(raw);


  return {
    zoho_customer_id: contactId,
    display_name: contactName,
    company_name: optionalString(raw, "company_name"),
    email: optionalString(raw, "email") ?? optionalString(raw, "contact_email"),
    phone: optionalString(raw, "phone") ?? optionalString(raw, "contact_phone"),
    billing_address: billingAddressResult.value,
    is_active: isActive,
    // Reappeared in a fresh Zoho fetch (or was explicitly resynced), so
    // it's back — clears any earlier archive from lib/zoho/sync.ts's
    // reconciliation, which only sets archived_at, never this mapper.
    archived_at: null,
    raw: raw as Json,
    synced_at: new Date().toISOString()
  };
}

export function mapZohoInvoice(raw: Record<string, unknown>): InvoiceInsert {
  const invoiceId = requiredString(raw, "invoice_id");

  return {
    zoho_invoice_id: invoiceId,
    customer_id: optionalString(raw, "customer_id"),
    customer_name: optionalString(raw, "customer_name"),
    invoice_number: optionalString(raw, "invoice_number"),
    status: optionalString(raw, "status") ?? "unknown",
    date: optionalString(raw, "date"),
    due_date: optionalString(raw, "due_date"),
    // Zoho's own `total` is net of any invoice-level `adjustment` (e.g. a
    // payment-gateway/bank fee deducted before the amount hits Accounts
    // Receivable), so it can read lower than what was actually credited to
    // the invoice's account. Subtracting `adjustment` back out recovers the
    // real credited amount — `balance` is left as Zoho reports it, since
    // that fee isn't something the customer still owes.
    total: (optionalNumber(raw, "total") ?? 0) - (optionalNumber(raw, "adjustment") ?? 0),
    balance: optionalNumber(raw, "balance") ?? 0,
    currency_code: optionalString(raw, "currency_code"),
    item_name: getItemName(raw),
    // Only meaningfully populated for zero-total invoices (a direct/
    // non-cash ubhayam, where the subject line records what was donated
    // instead of an amount). Zoho's own field is "subject_content"; the
    // main sync's fetchZohoInvoices backfill normalizes it to "subject"
    // before this mapper runs, but resyncZohoRecords calls this mapper
    // directly on Zoho's raw detail response, so both keys are checked.
    subject: optionalString(raw, "subject") ?? optionalString(raw, "subject_content"),
    // Patched in by fetchZohoInvoices for "General" invoices; on a resync
    // the raw record is Zoho's detail response, so read the line item.
    ...itemDescriptionField(raw),
    archived_at: null,
    raw: raw as Json,
    synced_at: new Date().toISOString()
  };
}

export function mapZohoExpense(raw: Record<string, unknown>): ExpenseInsert {
  const expenseId = requiredString(raw, "expense_id");

  return {
    zoho_expense_id: expenseId,
    vendor_name: optionalString(raw, "vendor_name") ?? optionalString(raw, "contact_name"),
    expense_number: optionalString(raw, "expense_number") ?? optionalString(raw, "reference_number"),
    status: optionalString(raw, "status") ?? "unknown",
    date: optionalString(raw, "date"),
    due_date: optionalString(raw, "due_date"),
    total: optionalNumber(raw, "total") ?? 0,
    balance: optionalNumber(raw, "balance") ?? 0,
    currency_code: optionalString(raw, "currency_code"),
    account_name: optionalString(raw, "account_name"),
    paid_through_account_name: optionalString(raw, "paid_through_account_name"),
    description: optionalString(raw, "description"),
    archived_at: null,
    raw: raw as Json,
    synced_at: new Date().toISOString()
  };
}

export function mapZohoBill(raw: Record<string, unknown>): BillInsert {
  const billId = requiredString(raw, "bill_id");

  return {
    zoho_bill_id: billId,
    vendor_name: optionalString(raw, "vendor_name") ?? optionalString(raw, "contact_name"),
    bill_number: optionalString(raw, "bill_number") ?? optionalString(raw, "reference_number"),
    status: optionalString(raw, "status") ?? "unknown",
    date: optionalString(raw, "date"),
    due_date: optionalString(raw, "due_date"),
    total: optionalNumber(raw, "total") ?? 0,
    balance: optionalNumber(raw, "balance") ?? 0,
    currency_code: optionalString(raw, "currency_code"),
    account_name: optionalString(raw, "account_name"),
    item_name: getItemName(raw),
    archived_at: null,
    raw: raw as Json,
    synced_at: new Date().toISOString()
  };
}

/**
 * Pulls the payments off a bill's DETAIL response. Returns null — not an
 * empty array — when the bill carries no `payments` key at all, which means
 * this bill was served from the list endpoint and its stored payments must
 * be left alone. An empty array is a real answer: Zoho says nothing has
 * been paid against it.
 */
export function mapZohoBillPayments(raw: Record<string, unknown>): BillPaymentInsert[] | null {
  const billId = optionalString(raw, "bill_id");
  if (!billId || !Array.isArray(raw.payments)) {
    return null;
  }

  const syncedAt = new Date().toISOString();

  return (raw.payments as unknown[]).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const payment = entry as Record<string, unknown>;

    const paymentId = optionalString(payment, "payment_id");
    const billPaymentId = optionalString(payment, "bill_payment_id");

    // One vendor payment can be split across several bills, so the stable
    // identity is the per-bill application, not the payment itself.
    const key = billPaymentId ?? (paymentId ? `${billId}:${paymentId}` : null);
    if (!key) return [];

    return [
      {
        payment_key: key,
        zoho_bill_id: billId,
        zoho_payment_id: paymentId,
        zoho_bill_payment_id: billPaymentId,
        payment_number: optionalString(payment, "payment_number"),
        date: optionalString(payment, "date"),
        amount: optionalNumber(payment, "amount") ?? 0,
        payment_mode: optionalString(payment, "payment_mode"),
        reference_number: optionalString(payment, "reference_number"),
        description: optionalString(payment, "description"),
        paid_through_account_name: optionalString(payment, "paid_through_account_name"),
        raw: payment as Json,
        synced_at: syncedAt
      }
    ];
  });
}

function requiredString(raw: Record<string, unknown>, key: string) {
  const value = optionalString(raw, key);

  if (!value) {
    throw new Error(`Zoho payload missing ${key}`);
  }

  return value;
}

function optionalString(raw: Record<string, unknown>, key: string) {
  const value = raw[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function optionalNumber(raw: Record<string, unknown>, key: string) {
  const value = raw[key];

  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function optionalBoolean(raw: Record<string, unknown>, key: string) {
  const value = raw[key];

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }

  return null;
}

function getCustomerIsActive(raw: Record<string, unknown>) {
  const status = optionalString(raw, "status");

  if (status) {
    return status.trim().toLowerCase() === "active";
  }

  return optionalBoolean(raw, "is_active") ?? true;
}

// Spread in only when there is a value, so invoices without one don't name
// the column at all — a sync still works before the column is added.
function itemDescriptionField(raw: Record<string, unknown>): { item_description?: string } {
  const direct = optionalString(raw, "item_description");
  if (direct) return { item_description: direct };

  const lineItems = raw.line_items;
  if (!Array.isArray(lineItems)) return {};
  const firstLineItem = lineItems.find((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  const description = firstLineItem ? optionalString(firstLineItem, "description") : null;
  return description ? { item_description: description } : {};
}

function getItemName(raw: Record<string, unknown>) {
  const directItemName = optionalString(raw, "item_name") ?? optionalString(raw, "itemName");
  if (directItemName) {
    return directItemName;
  }

  const lineItems = raw.line_items;
  if (!Array.isArray(lineItems)) {
    return null;
  }

  const firstLineItem = lineItems.find((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  return firstLineItem ? optionalString(firstLineItem, "name") : null;
}

function buildAddressParts(address: Record<string, unknown>) {
  return [
    optionalString(address, "address"),
    optionalString(address, "street"),
    optionalString(address, "street2"),
    optionalString(address, "city"),
    optionalString(address, "state"),
    optionalString(address, "zip"),
    optionalString(address, "postal_code"),
    optionalString(address, "country")
  ].filter((value): value is string => Boolean(value));
}

function getBillingAddress(raw: Record<string, unknown>) {
  const directCandidates = [
    ["billing_address", optionalString(raw, "billing_address")],
    ["address", optionalString(raw, "address")],
    ["billingAddress", optionalString(raw, "billingAddress")],
    ["billing_address_line", optionalString(raw, "billing_address_line")],
    ["address_line1", optionalString(raw, "address_line1")]
  ];

  for (const [source, value] of directCandidates) {
    if (value) {
      return { value, source };
    }
  }

  const nestedObjects = [
    ["address", raw.address],
    ["billing_address", raw.billing_address],
    ["contact.address", (raw.contact as Record<string, unknown> | undefined)?.address],
    ["contact.billing_address", (raw.contact as Record<string, unknown> | undefined)?.billing_address],
    ["contact.billingAddress", (raw.contact as Record<string, unknown> | undefined)?.billingAddress]
  ] as const;

  for (const [source, nestedObject] of nestedObjects) {
    if (nestedObject && typeof nestedObject === "object") {
      const candidate = nestedObject as Record<string, unknown>;
      const explicitAddress = optionalString(candidate, "address");
      if (explicitAddress) {
        return { value: explicitAddress, source: `${source}.address` };
      }

      const parts = buildAddressParts(candidate);
      if (parts.length > 0) {
        return { value: parts.join(", "), source };
      }
    }
  }

  return { value: null, source: "none" };
}
