import { z } from "zod";
import { isGeneralCustomerName } from "@/lib/reports/constants";
import type { ZohoAccountLedger } from "@/lib/zoho/account-months";

const TokenResponse = z.object({
  access_token: z.string(),
  expires_in: z.number().optional(),
  token_type: z.string().optional()
});

const CustomerResponse = z.object({
  contacts: z.array(z.record(z.unknown())).default([])
});

const CustomerDetailResponse = z.object({
  contact: z.record(z.unknown()).optional()
});

const InvoiceResponse = z.object({
  invoices: z.array(z.record(z.unknown())).default([])
});

const InvoiceDetailResponse = z.object({
  invoice: z.record(z.unknown()).optional()
});

const ExpenseResponse = z.object({
  expenses: z.array(z.record(z.unknown())).default([])
});

const ExpenseDetailResponse = z.object({
  expense: z.record(z.unknown()).optional()
});

const BillResponse = z.object({
  bills: z.array(z.record(z.unknown())).default([])
});

const BillDetailResponse = z.object({
  bill: z.record(z.unknown()).optional()
});

const PageContext = z.object({
  has_more_page: z.boolean().optional()
});

type ZohoListResource =
  | "contacts"
  | "invoices"
  | "expenses"
  | "bills"
  | "bankaccounts"
  | "chartofaccounts/transactions";
const DEFAULT_CUSTOMER_DETAIL_CONCURRENCY = 4;
const CUSTOMER_DETAIL_MAX_ATTEMPTS = 3;
const DEFAULT_INVOICE_DETAIL_CONCURRENCY = 4;
const INVOICE_DETAIL_MAX_ATTEMPTS = 3;
const DEFAULT_BILL_DETAIL_CONCURRENCY = 4;
const BILL_DETAIL_MAX_ATTEMPTS = 3;
const EXPENSE_DETAIL_MAX_ATTEMPTS = 3;
const LIST_PAGE_MAX_ATTEMPTS = 3;
const DEFAULT_LIST_MAX_PAGES = 100;
const FETCH_TIMEOUT_MS = 30000;

// Every Zoho API call goes through this instead of the bare fetch() so a
// hung response can't block a sync indefinitely — the only backstop before
// this was Vercel's hard maxDuration kill on the whole request.
async function fetchWithTimeout(url: string | URL, init: RequestInit = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function getZohoAccessToken() {
  const accountsBaseUrl = getEnv("ZOHO_ACCOUNTS_BASE_URL", "https://accounts.zoho.com");
  const params = new URLSearchParams({
    refresh_token: getEnv("ZOHO_REFRESH_TOKEN"),
    client_id: getEnv("ZOHO_CLIENT_ID"),
    client_secret: getEnv("ZOHO_CLIENT_SECRET"),
    grant_type: "refresh_token"
  });

  const response = await fetchWithTimeout(`${accountsBaseUrl}/oauth/v2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: params.toString(),
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`Zoho token refresh failed with ${response.status}`);
  }

  return TokenResponse.parse(await response.json()).access_token;
}

/**
 * What the sync already knows about a customer, and all it needs to decide
 * whether this run has to spend a per-contact detail call on it.
 */
export type ExistingCustomerSyncState = {
  /** Supabase already holds an address for this customer. */
  hasBillingAddress: boolean;
  /** Zoho's own last_modified_time as of the last sync of this customer. */
  lastModifiedTime: string | null;
};

/**
 * The contacts *list* carries a contact's name, company, email and phone but
 * no address, so an address costs a call per contact. Paying that for every
 * customer on every sync burns the daily API limit; never paying it (what
 * this used to do once a customer existed) leaves the portal stuck on
 * whatever Zoho said the first time.
 *
 * So it is paid exactly when it can tell us something new:
 *   - a customer we have never synced,
 *   - one whose address we still don't have, or
 *   - one Zoho reports as modified since we last looked.
 *
 * Everything else the list already answers, and the fields it carries are
 * reconciled against the portal's own copy in lib/zoho/reconcile-customer.ts.
 */
export function needsCustomerDetail(
  listCustomer: Record<string, unknown> | undefined,
  existing: ExistingCustomerSyncState | undefined
) {
  if (!existing || !listCustomer) return true;
  if (!existing.hasBillingAddress) return true;

  // Inequality, not "newer than": any difference means Zoho's copy moved,
  // and comparing the strings avoids parsing Zoho's timezone offsets. A
  // customer stored before this was tracked has null here and pays for one
  // detail call, once.
  return zohoLastModifiedTime(listCustomer) !== existing.lastModifiedTime;
}

export function zohoLastModifiedTime(record: Record<string, unknown>) {
  const value = record.last_modified_time;
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function fetchZohoCustomers(
  accessToken: string,
  limit?: number,
  existingCustomers = new Map<string, ExistingCustomerSyncState>()
) {
  const payload = await fetchZohoList(accessToken, "contacts", limit);
  const customers = CustomerResponse.parse(payload).contacts;

  if (customers.length === 0) {
    return [];
  }

  const customerIds = customers
    .map((customer) => getCustomerId(customer))
    .filter((value): value is string => Boolean(value))
    .slice(0, limit);

  if (customerIds.length === 0) {
    return customers;
  }

  const customersById = new Map<string, Record<string, unknown>>();
  customers.forEach((customer) => {
    const customerId = getCustomerId(customer);
    if (customerId) {
      customersById.set(customerId, customer);
    }
  });

  const detailedCustomers = await mapWithConcurrency(
    customerIds,
    getCustomerDetailConcurrency(),
    async (customerId) => {
      const listCustomer = customersById.get(customerId);

      // The payload returned here is Zoho's, untouched — the portal's own
      // values are folded in later, against what Zoho said last time, so
      // `raw` stays a faithful record of Zoho's copy. Overwriting it with
      // merged values (which is what this did) made the next sync unable to
      // tell a Zoho change from a portal edit.
      if (!needsCustomerDetail(listCustomer, existingCustomers.get(customerId))) {
        return listCustomer ?? null;
      }

      const detailedCustomer = await fetchZohoCustomerDetail(accessToken, customerId);
      return detailedCustomer ?? listCustomer ?? null;
    }
  );

  return detailedCustomers.filter((customer): customer is Record<string, unknown> => Boolean(customer));
}

export async function fetchZohoInvoices(
  accessToken: string,
  existingItemNames = new Map<string, string | null>(),
  existingSubjects = new Map<string, string>(),
  existingDescriptions = new Map<string, string>()
) {
  const payload = await fetchZohoList(accessToken, "invoices");
  const invoices = InvoiceResponse.parse(payload).invoices;

  if (invoices.length === 0) {
    return [];
  }

  const invoiceIdsForDetail = new Set<string>();

  invoices.forEach((invoice) => {
    const invoiceId = getInvoiceId(invoice);
    if (!invoiceId) {
      return;
    }

    // Already-synced invoices skip the detail call entirely to conserve
    // Zoho's daily API limit, even if their item name isn't captured yet.
    if (!hasInvoiceItemName(invoice) && !existingItemNames.has(invoiceId)) {
      invoiceIdsForDetail.add(invoiceId);
    }

    // A zero-total invoice is a direct/non-cash ubhayam whose subject line
    // records what was donated — worth a detail call regardless of item
    // name, but only until a subject is actually captured (existingSubjects
    // only contains invoices that already have one, so this keeps retrying
    // otherwise, same as bills' account_name/item_name backfill).
    if (isZeroTotalInvoice(invoice) && !existingSubjects.has(invoiceId)) {
      invoiceIdsForDetail.add(invoiceId);
    }

    // An invoice from the catch-all "General" customer has no named donor;
    // its line-item description is what says what the amount was. Only
    // these invoices pay for the call, and only until one is captured.
    if (isGeneralCustomerName(optionalStringField(invoice, "customer_name")) && !existingDescriptions.has(invoiceId)) {
      invoiceIdsForDetail.add(invoiceId);
    }
  });

  // Only item_name/subject are pulled from the detail endpoint and merged
  // in; the rest of the invoice (total, balance, etc.) always comes from
  // the list endpoint. Zoho's invoice detail response has been observed
  // reporting `total` as the net amount actually received rather than the
  // billed total (matching `payment_made`, not `sub_total`/line items) for
  // at least one invoice, so it can't be trusted wholesale — the same
  // reason bills only pull account_name/item_name out of their detail
  // response instead of replacing the whole record (see
  // enrichBillWithLineItemDetails below).
  const detailById = new Map<
    string,
    { itemName: string | null; subject: string | null; description: string | null }
  >();

  if (invoiceIdsForDetail.size > 0) {
    const detailResults = await mapWithConcurrency(
      Array.from(invoiceIdsForDetail),
      getInvoiceDetailConcurrency(),
      async (invoiceId) => {
        const detail = await fetchZohoInvoiceDetail(accessToken, invoiceId);
        return {
          invoiceId,
          itemName: detail ? extractItemNameFromInvoiceDetail(detail) : null,
          subject: detail ? extractSubjectFromInvoiceDetail(detail) : null,
          description: detail ? extractItemDescriptionFromInvoiceDetail(detail) : null
        };
      }
    );

    detailResults.forEach(({ invoiceId, itemName, subject, description }) => {
      detailById.set(invoiceId, { itemName, subject, description });
    });
  }

  return invoices.map((invoice) => {
    const invoiceId = getInvoiceId(invoice);
    if (!invoiceId) {
      return invoice;
    }

    const patch: Record<string, unknown> = {};

    const existingItemName = existingItemNames.get(invoiceId);
    const backfilledItemName = detailById.get(invoiceId)?.itemName;
    if (existingItemName) {
      patch.item_name = existingItemName;
    } else if (backfilledItemName) {
      patch.item_name = backfilledItemName;
    }

    const existingSubject = existingSubjects.get(invoiceId);
    const backfilledSubject = detailById.get(invoiceId)?.subject;
    if (existingSubject) {
      patch.subject = existingSubject;
    } else if (backfilledSubject) {
      patch.subject = backfilledSubject;
    }

    const existingDescription = existingDescriptions.get(invoiceId);
    const backfilledDescription = detailById.get(invoiceId)?.description;
    if (existingDescription) {
      patch.item_description = existingDescription;
    } else if (backfilledDescription) {
      patch.item_description = backfilledDescription;
    }

    return Object.keys(patch).length > 0 ? { ...invoice, ...patch } : invoice;
  });
}

export async function fetchZohoExpenses(accessToken: string) {
  const payload = await fetchZohoList(accessToken, "expenses");
  return ExpenseResponse.parse(payload).expenses;
}

export type BillDetail = {
  accountName: string | null;
  itemName: string | null;
  /** Sum of the bill's already-stored payment rows, used to spot new ones. */
  paidRecorded: number;
};

function billAmountPaid(bill: Record<string, unknown>) {
  const total = Number(bill.total ?? 0);
  const balance = Number(bill.balance ?? 0);
  const paid = total - balance;
  return Number.isFinite(paid) ? paid : 0;
}

// Zoho's bill LIST endpoint reports total and balance but not the payments
// behind them, so a bill whose recorded payments don't add up to
// total - balance has a payment we haven't captured. That difference shows
// up in the cheap list call, so a bill costs a detail fetch exactly once
// per new payment rather than on every sync.
function needsPaymentBackfill(bill: Record<string, unknown>, existing: BillDetail | undefined) {
  if (!existing) return true;
  return Math.abs(billAmountPaid(bill) - existing.paidRecorded) > 0.005;
}

export async function fetchZohoBills(accessToken: string, existingBillDetails = new Map<string, BillDetail>()) {
  const payload = await fetchZohoList(accessToken, "bills");
  const bills = BillResponse.parse(payload).bills;

  if (bills.length === 0) {
    return [];
  }

  const billsById = new Map<string, Record<string, unknown>>();
  const billIdsForDetail: string[] = [];

  bills.forEach((bill) => {
    const billId = getBillId(bill);
    if (!billId) {
      return;
    }

    billsById.set(billId, bill);

    // Already-synced bills with both an account and item name, and whose
    // stored payments already account for everything paid, skip the detail
    // call entirely to conserve Zoho's daily API limit. Bills still missing
    // either value keep getting retried until Zoho returns line items for
    // them, and a bill that has since been paid against is re-fetched once
    // to pick up the new payment.
    if (needsPaymentBackfill(bill, existingBillDetails.get(billId))) {
      billIdsForDetail.push(billId);
    }
  });

  if (billIdsForDetail.length === 0) {
    return bills.map((bill) => mergeBillDetail(bill, existingBillDetails));
  }


  const detailedBills = await mapWithConcurrency(
    billIdsForDetail,
    getBillDetailConcurrency(),
    async (billId) => {
      const detailedBill = await fetchZohoBillDetail(accessToken, billId);
      return detailedBill ?? billsById.get(billId) ?? null;
    }
  );

  const detailedBillsById = new Map<string, Record<string, unknown>>();
  detailedBills.forEach((bill) => {
    const billId = bill ? getBillId(bill) : null;
    if (billId && bill) {
      detailedBillsById.set(billId, bill);
    }
  });

  return bills.map((bill) => {
    const billId = getBillId(bill);
    if (!billId) {
      return bill;
    }

    if (!needsPaymentBackfill(bill, existingBillDetails.get(billId))) {
      return mergeBillDetail(bill, existingBillDetails);
    }

    return detailedBillsById.get(billId) ?? bill;
  });
}

// Deliberately leaves `payments` off the returned object. Its absence is
// how the sync knows this bill was not re-fetched and its stored payment
// rows must be left as they are — an empty array would read as "Zoho says
// this bill has no payments" and wipe them.
function mergeBillDetail(bill: Record<string, unknown>, existingBillDetails: Map<string, BillDetail>) {
  const billId = getBillId(bill);
  const existing = billId ? existingBillDetails.get(billId) : undefined;
  return existing ? { ...bill, account_name: existing.accountName, item_name: existing.itemName } : bill;
}

export async function fetchZohoCustomerDetail(accessToken: string, customerId: string) {
  const booksBaseUrl = getEnv("ZOHO_BOOKS_BASE_URL", "https://www.zohoapis.com/books/v3");
  const organizationId = getEnv("ZOHO_ORGANIZATION_ID");
  const url = new URL(`${booksBaseUrl}/contacts/${customerId}`);
  url.searchParams.set("organization_id", organizationId);

  for (let attempt = 1; attempt <= CUSTOMER_DETAIL_MAX_ATTEMPTS; attempt += 1) {
    const response = await fetchWithTimeout(url, {
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`
      },
      cache: "no-store"
    });

    if (response.ok) {
      const payload = await response.json();
      const detail = CustomerDetailResponse.parse(payload).contact;
      // console.log("[zoho][customerDetail]", {
      //   customerId,
      //   hasBillingAddress: Boolean(detail?.billing_address),
      //   billingAddress: detail?.billing_address
      // });
      return detail ?? null;
    }

    if (response.status === 429 && attempt < CUSTOMER_DETAIL_MAX_ATTEMPTS) {
      const delayMs = getRetryDelayMs(response, attempt);
      console.warn(
        `Zoho contact detail fetch rate limited for ${customerId} with 429; retrying attempt ${attempt + 1}/${CUSTOMER_DETAIL_MAX_ATTEMPTS} after ${delayMs}ms`
      );
      await delay(delayMs);
      continue;
    }

    console.warn(`Zoho contact detail fetch failed for ${customerId} with ${response.status}`);
    return null;
  }

  return null;
}

export async function fetchZohoInvoiceDetail(accessToken: string, invoiceId: string) {
  const booksBaseUrl = getEnv("ZOHO_BOOKS_BASE_URL", "https://www.zohoapis.com/books/v3");
  const organizationId = getEnv("ZOHO_ORGANIZATION_ID");
  const url = new URL(`${booksBaseUrl}/invoices/${invoiceId}`);
  url.searchParams.set("organization_id", organizationId);

  for (let attempt = 1; attempt <= INVOICE_DETAIL_MAX_ATTEMPTS; attempt += 1) {
    const response = await fetchWithTimeout(url, {
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`
      },
      cache: "no-store"
    });

    if (response.ok) {
      const payload = (await response.json()) as Record<string, unknown>;
      return InvoiceDetailResponse.parse(payload).invoice ?? payload;
    }

    if (response.status === 429 && attempt < INVOICE_DETAIL_MAX_ATTEMPTS) {
      const delayMs = getRetryDelayMs(response, attempt);
      console.warn(
        `Zoho invoice detail fetch rate limited for ${invoiceId} with 429; retrying attempt ${attempt + 1}/${INVOICE_DETAIL_MAX_ATTEMPTS} after ${delayMs}ms`
      );
      await delay(delayMs);
      continue;
    }

    console.warn(`Zoho invoice detail fetch failed for ${invoiceId} with ${response.status}`);
    return null;
  }

  return null;
}

export async function fetchZohoBillDetail(accessToken: string, billId: string) {
  const booksBaseUrl = getEnv("ZOHO_BOOKS_BASE_URL", "https://www.zohoapis.com/books/v3");
  const organizationId = getEnv("ZOHO_ORGANIZATION_ID");
  const url = new URL(`${booksBaseUrl}/bills/${billId}`);
  url.searchParams.set("organization_id", organizationId);

  for (let attempt = 1; attempt <= BILL_DETAIL_MAX_ATTEMPTS; attempt += 1) {
    const response = await fetchWithTimeout(url, {
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`
      },
      cache: "no-store"
    });

    if (response.ok) {
      const payload = (await response.json()) as Record<string, unknown>;
      const bill = BillDetailResponse.parse(payload).bill ?? payload;
      return enrichBillWithLineItemDetails(bill);
    }

    if (response.status === 429 && attempt < BILL_DETAIL_MAX_ATTEMPTS) {
      const delayMs = getRetryDelayMs(response, attempt);
      console.warn(
        `Zoho bill detail fetch rate limited for ${billId} with 429; retrying attempt ${attempt + 1}/${BILL_DETAIL_MAX_ATTEMPTS} after ${delayMs}ms`
      );
      await delay(delayMs);
      continue;
    }

    console.warn(`Zoho bill detail fetch failed for ${billId} with ${response.status}`);
    return null;
  }

  return null;
}

// Only used for on-demand single-record resync (see resyncZohoRecords in
// lib/zoho/sync.ts); the bulk fetchZohoExpenses list call already returns
// everything mapExpense needs, so this isn't part of the regular sync path.
export async function fetchZohoExpenseDetail(accessToken: string, expenseId: string) {
  const booksBaseUrl = getEnv("ZOHO_BOOKS_BASE_URL", "https://www.zohoapis.com/books/v3");
  const organizationId = getEnv("ZOHO_ORGANIZATION_ID");
  const url = new URL(`${booksBaseUrl}/expenses/${expenseId}`);
  url.searchParams.set("organization_id", organizationId);

  for (let attempt = 1; attempt <= EXPENSE_DETAIL_MAX_ATTEMPTS; attempt += 1) {
    const response = await fetchWithTimeout(url, {
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`
      },
      cache: "no-store"
    });

    if (response.ok) {
      const payload = (await response.json()) as Record<string, unknown>;
      return ExpenseDetailResponse.parse(payload).expense ?? payload;
    }

    if (response.status === 429 && attempt < EXPENSE_DETAIL_MAX_ATTEMPTS) {
      const delayMs = getRetryDelayMs(response, attempt);
      console.warn(
        `Zoho expense detail fetch rate limited for ${expenseId} with 429; retrying attempt ${attempt + 1}/${EXPENSE_DETAIL_MAX_ATTEMPTS} after ${delayMs}ms`
      );
      await delay(delayMs);
      continue;
    }

    console.warn(`Zoho expense detail fetch failed for ${expenseId} with ${response.status}`);
    return null;
  }

  return null;
}

/**
 * Every bank and cash account with its full transaction list. Zoho's account
 * list only knows today's balance, so past month-ends have to be added up
 * from the transactions. Costs one call per account plus one per extra 200
 * transactions; accounts are read one at a time to stay gentle on the limit.
 */
export async function fetchZohoAccountLedgers(accessToken: string): Promise<ZohoAccountLedger[]> {
  const payload = await fetchZohoList(accessToken, "bankaccounts");
  const accounts = payload.bankaccounts as Record<string, unknown>[];
  const ledgers: ZohoAccountLedger[] = [];

  for (const account of accounts) {
    const accountId = optionalStringField(account, "account_id");
    if (!accountId) throw new Error("Zoho bank account without an id");

    const transactions = await fetchZohoList(accessToken, "chartofaccounts/transactions", undefined, {
      account_id: accountId
    });
    ledgers.push({
      accountId,
      accountName: optionalStringField(account, "account_name") ?? "Unnamed account",
      currentBalance: Number(account.current_balance ?? 0),
      transactions: transactions["chartofaccounts/transactions"] as Record<string, unknown>[]
    });
  }

  return ledgers;
}

async function fetchZohoList(
  accessToken: string,
  resource: ZohoListResource,
  limit?: number,
  params: Record<string, string> = {}
) {
  const booksBaseUrl = getEnv(
    "ZOHO_BOOKS_BASE_URL",
    "https://www.zohoapis.com/books/v3"
  );
  const organizationId = getEnv("ZOHO_ORGANIZATION_ID");

  const perPage = 200; // Zoho max allowed
  const allItems: Record<string, unknown>[] = [];
  let page = 1;

  const maxPages = getZohoListMaxPages();

  while (page <= maxPages) {
    const url = new URL(`${booksBaseUrl}/${resource}`);
    url.searchParams.set("organization_id", organizationId);
    url.searchParams.set("per_page", String(perPage));
    url.searchParams.set("page", String(page));
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));

    let response: Response | null = null;

    for (let attempt = 1; attempt <= LIST_PAGE_MAX_ATTEMPTS; attempt += 1) {
      response = await fetchWithTimeout(url, {
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
        },
        cache: "no-store",
      });

      if (response.ok) break;

      if (attempt < LIST_PAGE_MAX_ATTEMPTS) {
        const delayMs = getRetryDelayMs(response, attempt);
        console.warn(
          `Zoho ${resource} list fetch failed for page ${page} with ${response.status}; retrying attempt ${attempt + 1}/${LIST_PAGE_MAX_ATTEMPTS} after ${delayMs}ms`
        );
        await delay(delayMs);
      }
    }

    if (!response || !response.ok) {
      throw new Error(`Zoho ${resource} fetch failed with ${response?.status}`);
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const pageContext = PageContext.safeParse(payload.page_context).success
      ? PageContext.parse(payload.page_context)
      : null;

    // Zoho names the list after the last part of the path.
    const payloadKey = resource.split("/").pop() ?? resource;
    const pageItems =
      (payload[payloadKey] as unknown[] | undefined) ?? [];

    const normalizedItems = pageItems.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object"
    );

    // If a limit is specified, don't exceed it.
    if (limit !== undefined) {
      allItems.push(
        ...normalizedItems.slice(0, limit - allItems.length)
      );
    } else {
      allItems.push(...normalizedItems);
    }

    // Stop when we've reached the requested limit.
    if (limit !== undefined && allItems.length >= limit) {
      break;
    }

    if (pageContext?.has_more_page === false) {
      break;
    }

    if (!pageContext && normalizedItems.length < perPage) {
      break;
    }

    if (normalizedItems.length === 0) {
      break;
    }

    page++;
  }

  if (page > maxPages) {
    console.warn(`Zoho ${resource} fetch stopped after ${maxPages} pages; increase ZOHO_LIST_MAX_PAGES if more records exist`);
  }

  return { [resource]: allItems } as Record<string, unknown>;
}

function getCustomerId(customer: Record<string, unknown>) {
  const candidate = customer.contact_id ?? customer.contactId ?? customer.id;
  return typeof candidate === "string" && candidate.trim() !== "" ? candidate : null;
}

function getInvoiceId(invoice: Record<string, unknown>) {
  const candidate = invoice.invoice_id ?? invoice.invoiceId ?? invoice.id;
  return typeof candidate === "string" && candidate.trim() !== "" ? candidate : null;
}

function extractItemNameFromInvoiceDetail(detail: Record<string, unknown>): string | null {
  if (typeof detail.item_name === "string" && detail.item_name.trim() !== "") {
    return detail.item_name;
  }

  if (!Array.isArray(detail.line_items)) {
    return null;
  }

  const firstLineItem = detail.line_items.find(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object"
  );
  const name = firstLineItem?.name;
  return typeof name === "string" && name.trim() !== "" ? name : null;
}

function extractSubjectFromInvoiceDetail(detail: Record<string, unknown>): string | null {
  // Zoho's field is "subject_content" (a templated field), not "subject".
  return typeof detail.subject_content === "string" && detail.subject_content.trim() !== "" ? detail.subject_content : null;
}

// The first line item's description — for a "General" invoice, the only
// record of what the amount was for.
function extractItemDescriptionFromInvoiceDetail(detail: Record<string, unknown>): string | null {
  const lineItem = getFirstRecordFromArray(detail.line_items);
  const description = lineItem?.description;
  return typeof description === "string" && description.trim() !== "" ? description.trim() : null;
}

function optionalStringField(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

// A direct/non-cash ubhayam is recorded as a zero-total invoice with the
// donation detail in the subject line instead of an amount.
function isZeroTotalInvoice(invoice: Record<string, unknown>) {
  const total = invoice.total;
  return typeof total === "number" ? total === 0 : Number(total ?? 0) === 0;
}

function getBillId(bill: Record<string, unknown>) {
  const candidate = bill.bill_id ?? bill.billId ?? bill.id;
  return typeof candidate === "string" && candidate.trim() !== "" ? candidate : null;
}

function getFirstRecordFromArray(value: unknown): Record<string, unknown> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  return value.find((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
}

// Zoho's bill list endpoint never includes account_name/item_name (they
// live on line items and are only returned by the detail endpoint), so
// every bill needs this enrichment to surface those two fields.
export function enrichBillWithLineItemDetails(bill: Record<string, unknown>) {
  const firstLineItem = getFirstRecordFromArray(bill.line_items);

  const accountName =
    typeof bill.account_name === "string" && bill.account_name.trim() !== ""
      ? bill.account_name
      : typeof firstLineItem?.account_name === "string" && firstLineItem.account_name.trim() !== ""
        ? firstLineItem.account_name
        : null;

  // Falls back to the line item's description: plenty of vendor bills carry
  // the detail there and leave `name` empty, and a bill row reading only
  // "Sri Murugan Granites — —" says nothing about what was bought. Scoped to
  // bills on purpose: an invoice's item_name is what the fund reports filter
  // on (item_name.ilike), so widening that would change which invoices a
  // report counts, not just what it displays.
  const itemName =
    typeof bill.item_name === "string" && bill.item_name.trim() !== ""
      ? bill.item_name
      : typeof firstLineItem?.name === "string" && firstLineItem.name.trim() !== ""
        ? firstLineItem.name
        : typeof firstLineItem?.description === "string" && firstLineItem.description.trim() !== ""
          ? firstLineItem.description
          : null;

  return { ...bill, account_name: accountName, item_name: itemName };
}

function hasInvoiceItemName(invoice: Record<string, unknown>) {
  if (typeof invoice.item_name === "string" && invoice.item_name.trim() !== "") {
    return true;
  }

  if (!Array.isArray(invoice.line_items)) {
    return false;
  }

  return invoice.line_items.some((item) => {
    if (!item || typeof item !== "object") {
      return false;
    }

    const name = (item as Record<string, unknown>).name;
    return typeof name === "string" && name.trim() !== "";
  });
}

async function mapWithConcurrency<TInput, TOutput>(
  items: TInput[],
  concurrency: number,
  mapper: (item: TInput) => Promise<TOutput>
) {
  const results = new Array<TOutput>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex]);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, worker));
  return results;
}

function getCustomerDetailConcurrency() {
  const parsed = Number(process.env.ZOHO_CUSTOMER_DETAIL_CONCURRENCY);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_CUSTOMER_DETAIL_CONCURRENCY;
}

function getInvoiceDetailConcurrency() {
  const parsed = Number(process.env.ZOHO_INVOICE_DETAIL_CONCURRENCY);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_INVOICE_DETAIL_CONCURRENCY;
}

function getBillDetailConcurrency() {
  const parsed = Number(process.env.ZOHO_BILL_DETAIL_CONCURRENCY);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_BILL_DETAIL_CONCURRENCY;
}

function getZohoListMaxPages() {
  const parsed = Number(process.env.ZOHO_LIST_MAX_PAGES);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_LIST_MAX_PAGES;
}

function getRetryDelayMs(response: Response, attempt: number) {
  const retryAfter = response.headers.get("retry-after");

  if (retryAfter) {
    const retryAfterSeconds = Number(retryAfter);
    if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
      return retryAfterSeconds * 1000;
    }

    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) {
      return Math.max(0, retryAt - Date.now());
    }
  }

  return Math.min(10000, 1000 * 2 ** (attempt - 1));
}

function delay(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getEnv(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}
