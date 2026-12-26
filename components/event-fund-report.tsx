"use client";

import { useMemo, useState } from "react";
import { formatCurrency, formatDateOnly } from "@/lib/format";
import { ExportMenu } from "@/components/ui/export-menu";
import { CellValue } from "@/components/ui/cell-value";
import { Section } from "@/components/ui/section";
import { FilterField, ReportToolbar } from "@/components/ui/report-toolbar";
import {
  exportToCsv,
  exportToHtml,
  exportSectionsToCsv,
  exportSectionsToHtml,
  exportSectionToImage,
  printReportSection,
  type ExportCell,
  type ExportSection
} from "@/lib/export";
import { useUrlParamSetter } from "@/lib/reports/use-url-param";
import { BillsTable } from "@/components/reports/bills-table";
import { paymentExportRows, type BillPaymentRow } from "@/lib/reports/bill-payments";
import { PrintNote, SectionTitle, usePrintPeriod } from "@/components/reports/print-parts";

export type EventContributionRow = {
  year: string;
  donorName: string | null;
  /** What the amount was for — set on "General" (no named donor) rows. */
  note?: string | null;
  group: string | null;
  phone: string | null;
  address: string | null;
  isMember: boolean;
  total: number;
};

export type EventExpenseRow = {
  year: string;
  id: string;
  itemName: string | null;
  date: string | null;
  total: number;
};

export type EventBillRow = {
  year: string;
  id: string;
  number: string | null;
  vendorName: string | null;
  /** What the bill was for — Zoho's line item, shown beside the vendor. */
  itemName?: string | null;
  date: string | null;
  total: number;
  balance: number;
  /** Individual Zoho payments applied to this bill. */
  payments?: BillPaymentRow[];
};

// Matches the per-member Silai fund minimum used elsewhere as a general
// "reached a meaningful amount" full/partial/none indicator.
const FULL_AMOUNT_THRESHOLD = 3000;

// A minimum of 0 means the event has no target: any contribution is "full".
function amountClass(total: number, minimum: number) {
  if (total > 0 && total >= minimum) return "cell-success";
  if (total > 0) return "cell-warning";
  return "cell-danger";
}

function amountCell(total: number, minimum: number): ExportCell {
  const value = formatCurrency(total);
  if (total > 0 && total >= minimum) return { value, highlight: "success" };
  if (total > 0) return { value, highlight: "warning" };
  return { value, highlight: "danger" };
}

function sumTotals<T extends { total: number }>(rows: T[]) {
  return rows.reduce((sum, row) => sum + row.total, 0);
}

type EventFundReportProps = {
  title: string;
  subtitle?: string;
  fileSlug: string;
  printTarget: string;
  contributionRows: EventContributionRow[];
  expenseRows: EventExpenseRow[];
  billRows: EventBillRow[];
  initialYear?: string;
  initialShowAllMembers?: boolean;
  initialHidePhones?: boolean;
  /** Per-member amount that counts as fully contributed; 0 = no minimum. */
  minimumAmount?: number;
};

export function EventFundReport({
  title,
  subtitle,
  fileSlug,
  printTarget,
  contributionRows,
  expenseRows,
  billRows,
  initialYear,
  initialShowAllMembers = false,
  initialHidePhones = false,
  minimumAmount = FULL_AMOUNT_THRESHOLD
}: EventFundReportProps) {
  const years = useMemo(() => {
    const set = new Set<string>();
    contributionRows.forEach((row) => set.add(row.year));
    expenseRows.forEach((row) => set.add(row.year));
    billRows.forEach((row) => set.add(row.year));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [contributionRows, expenseRows, billRows]);

  const [selectedYear, setSelectedYear] = useState(initialYear ?? years[0] ?? "");
  const [showBillPayments, setShowBillPayments] = useState(false);
  const [showAllMembers, setShowAllMembers] = useState(initialShowAllMembers);
  const [hidePhones, setHidePhones] = useState(initialHidePhones);
  const setUrlParams = useUrlParamSetter();

  const handleYearChange = (year: string) => {
    setSelectedYear(year);
    setUrlParams({ year });
  };

  const handleShowAllMembersChange = (checked: boolean) => {
    setShowAllMembers(checked);
    setUrlParams({ all: checked ? "1" : null });
  };

  const handleHidePhonesChange = (checked: boolean) => {
    setHidePhones(checked);
    setUrlParams({ phones: checked ? "hide" : null });
  };

  usePrintPeriod(selectedYear, `${title} - ${selectedYear}`);

  const yearContributionRows = useMemo(
    () => contributionRows.filter((row) => row.year === selectedYear),
    [contributionRows, selectedYear]
  );
  const yearExpenseRows = useMemo(() => expenseRows.filter((row) => row.year === selectedYear), [expenseRows, selectedYear]);
  const yearBillRows = useMemo(() => billRows.filter((row) => row.year === selectedYear), [billRows, selectedYear]);

  // yearContributionRows includes every member (even those with total: 0) so
  // this toggle can reveal who hasn't paid yet for the selected year.
  const visibleContributionRows = useMemo(
    () => (showAllMembers ? yearContributionRows : yearContributionRows.filter((row) => row.total > 0)),
    [yearContributionRows, showAllMembers]
  );

  const totalContributions = sumTotals(yearContributionRows);
  const totalExpenses = sumTotals(yearExpenseRows);
  const totalBills = sumTotals(yearBillRows);
  const totalBillsDue = yearBillRows.reduce((sum, row) => sum + row.balance, 0);
  const totalBillsPaid = totalBills - totalBillsDue;
  const totalSpent = totalExpenses + totalBills;
  const balance = totalContributions - totalSpent;

  // One list of donors by name. It used to be split by street, which read
  // as a collection list rather than "who gave".
  const donorRows = useMemo(
    () =>
      [...visibleContributionRows].sort((a, b) =>
        (a.donorName ?? "").localeCompare(b.donorName ?? "", undefined, { sensitivity: "base" })
      ),
    [visibleContributionRows]
  );
  const visibleContributionTotal = sumTotals(donorRows);

  const exportPdf = () => printReportSection(printTarget);
  const exportImage = () => exportSectionToImage(printTarget, `${fileSlug}-${selectedYear}.png`);
  // Each section is addressable on its own, so its export menu covers that
  // section rather than the whole report.
  const sectionId = (part: string) => `${printTarget}-${part}`;
  const printPart = (part: string) => () => printReportSection(sectionId(part));
  const imagePart = (part: string) => () =>
    exportSectionToImage(sectionId(part), `${fileSlug}-${part}-${selectedYear}.png`);

  const metricsExportHeaders = ["Summary", "Amount"];
  const metricsExportRows = () => [
    ["Total Donations", formatCurrency(totalContributions)],
    ["Total Expenses", formatCurrency(totalSpent)],
    ["Balance", formatCurrency(balance)],
    ["Bills paid", formatCurrency(totalBillsPaid)],
    ["Bills still to be paid", formatCurrency(totalBillsDue)]
  ];

  const contributionExportHeaders = hidePhones ? ["Donor", "Address", "Amount"] : ["Donor", "Phone", "Address", "Amount"];
  const contributionExportRows = (): ExportCell[][] => [
    ...donorRows.map((row) => [
      row.note ? `${row.donorName ?? ""} — ${row.note}` : (row.donorName ?? ""),
      ...(hidePhones ? [] : [row.phone ?? ""]),
      row.address ?? "",
      amountCell(row.total, minimumAmount)
    ]),
    ["Total", ...(hidePhones ? [] : [""]), "", formatCurrency(visibleContributionTotal)]
  ];
  const contributionExportSections = (): ExportSection[] => [
    { title: `Donations (${donorRows.length})`, headers: contributionExportHeaders, rows: contributionExportRows() }
  ];

  const expenseExportHeaders = ["Item", "Date", "Amount"];
  const expenseExportRows = () => [
    ...yearExpenseRows.map((row) => [row.itemName ?? "", row.date ? formatDateOnly(row.date) : "", formatCurrency(row.total)]),
    ["Total", "", formatCurrency(totalExpenses)]
  ];

  const billExportHeaders = ["Bill #", "Shop / Person", "Item", "Date", "Total", "Paid", "To Pay"];
  // The export mirrors what's on screen: with the breakdown showing, each
  // bill's payments follow it as indented rows.
  const billExportRows = (): ExportCell[][] => [
    ...yearBillRows.flatMap((row) => [
      [
        row.number ?? "",
        row.vendorName ?? "",
        row.itemName ?? "",
        row.date ? formatDateOnly(row.date) : "",
        formatCurrency(row.total),
        formatCurrency(row.total - row.balance),
        { value: formatCurrency(row.balance), highlight: row.balance > 0 ? "danger" : "success" } as ExportCell
      ],
      ...(showBillPayments ? paymentExportRows(row.payments ?? [], 7, 5) : [])
    ]),
    ["Total", "", "", "", formatCurrency(totalBills), formatCurrency(totalBillsPaid), formatCurrency(totalBillsDue)]
  ];

  const fullReportSections = (): ExportSection[] => [
    { title: "Summary", headers: metricsExportHeaders, rows: metricsExportRows() },
    ...contributionExportSections(),
    { title: "Day-to-day Expenses", headers: expenseExportHeaders, rows: expenseExportRows() },
    { title: "Bills", headers: billExportHeaders, rows: billExportRows() }
  ];

  if (years.length === 0) {
    return (
      <div className="empty-state">
        <p>No data recorded yet.</p>
      </div>
    );
  }

  return (
    <div className="stack">
      {/* Year, the "show all members" toggle and the whole-report export in
          one strip. They used to be three separate bars scattered down the
          page, with the second toggle only discoverable after scrolling
          past the summary tiles. */}
      <ReportToolbar
        actions={
          <ExportMenu
            label="Export report"
            onExportCsv={() => exportSectionsToCsv(`${fileSlug}-${selectedYear}.csv`, fullReportSections())}
            onExportHtml={() =>
              exportSectionsToHtml(
                `${fileSlug}-${selectedYear}.html`,
                `${title} — ${selectedYear}`,
                fullReportSections()
              )
            }
            onExportPdf={exportPdf}
            onExportImage={exportImage}
          />
        }
      >
        <FilterField label="Year">
          <select
            id={`${fileSlug}-year`}
            className="select"
            aria-label="Year"
            value={selectedYear}
            onChange={(event) => handleYearChange(event.target.value)}
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </FilterField>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={showAllMembers}
            onChange={(event) => handleShowAllMembersChange(event.target.checked)}
          />
          Show all members (including not yet paid)
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={hidePhones}
            onChange={(event) => handleHidePhonesChange(event.target.checked)}
          />
          Hide phone numbers
        </label>
      </ReportToolbar>

      {/* Paper-only: the printed copy goes to the whole group, so it opens
          with the year and four plain sentences instead of the dashboard
          tiles (same layout as the Monthly Report). */}
      <div className="print-summary" aria-hidden="true">
        <div className="print-summary-head">
          Summary for <strong>{selectedYear}</strong>
        </div>
        <table className="print-summary-table">
          <tbody>
            <tr data-tone="income">
              <th>Donations</th>
              <td>Given for this event</td>
              <td className="num">{formatCurrency(totalContributions)}</td>
            </tr>
            <tr data-tone="expense">
              <th>Expenses</th>
              <td>
                Day-to-day {formatCurrency(totalExpenses)} + bills {formatCurrency(totalBills)}
              </td>
              <td className="num">{formatCurrency(totalSpent)}</td>
            </tr>
            <tr data-tone={balance >= 0 ? "income" : "expense"} className="print-summary-balance">
              <th>Balance</th>
              <td>Donations minus expenses</td>
              <td className="num">{formatCurrency(balance)}</td>
            </tr>
            <tr data-tone="bills">
              <th>Bills still to be paid</th>
              <td>
                {totalBills === 0
                  ? "No bills this year"
                  : `${formatCurrency(totalBillsPaid)} paid of ${formatCurrency(totalBills)} billed`}
              </td>
              <td className="num">{formatCurrency(totalBillsDue)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="metric-grid" aria-label={`${title} summary`}>
        <article className="metric-card" data-emphasis="lead" data-tone="income">
          <div className="metric-head">
            <span>Total Donations</span>
          </div>
          <div className="metric-value">{formatCurrency(totalContributions)}</div>
          {subtitle && <div className="metric-sub">{subtitle}</div>}
        </article>
        <article className="metric-card" data-tone="expense">
          <div className="metric-head">
            <span>Total Expenses</span>
          </div>
          <div className="metric-value">{formatCurrency(totalSpent)}</div>
          <div className="metric-sub">Day-to-day expenses + bills</div>
        </article>
        <article className="metric-card" data-tone="detail">
          <div className="metric-head">
            <span>Balance</span>
          </div>
          <div className="metric-value">{formatCurrency(balance)}</div>
          <div className="metric-sub">Donations minus expenses</div>
        </article>
        <article className="metric-card" data-tone="bills" data-state={totalBillsDue > 0 ? "critical" : "positive"}>
          <div className="metric-head">
            <span>Bills to Pay</span>
          </div>
          <div className="metric-value">{formatCurrency(totalBillsDue)}</div>
          <div className="metric-sub">
            {formatCurrency(totalBillsPaid)} paid of {formatCurrency(totalBills)}
          </div>
        </article>
      </div>

      <Section
        printId={sectionId("donations")}
        tone="income"
        title={<SectionTitle screen="Donations" print="1. Donations — who gave" />}
        count={donorRows.length}
        actions={
          <ExportMenu
            onExportCsv={() =>
              exportSectionsToCsv(
                `${fileSlug}-donations-${selectedYear}.csv`,
                contributionExportSections()
              )
            }
            onExportHtml={() =>
              exportSectionsToHtml(
                `${fileSlug}-donations-${selectedYear}.html`,
                `${title} — Donations`,
                contributionExportSections()
              )
            }
            onExportPdf={printPart("donations")}
            onExportImage={imagePart("donations")}
          />
        }
      >
        <PrintNote>Each donor&apos;s donation for {selectedYear}.</PrintNote>
        {donorRows.length > 0 ? (
          <div className="table-panel-scroll">
            <table
              className={`data-table data-table-cards data-table-donor-cards${hidePhones ? " data-table-no-phone" : ""}`}
            >
              <thead>
                <tr>
                  <th>Donor</th>
                  {!hidePhones && <th>Phone</th>}
                  <th>Address</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {donorRows.map((row, index) => (
                  <tr key={`${row.donorName ?? "unknown"}-${index}`}>
                    <td data-label="Donor">
                      {row.donorName ?? "—"}
                      {row.note && <span className="donor-note">{row.note}</span>}
                    </td>
                    {!hidePhones && (
                      <td data-label="Phone">
                        <CellValue value={row.phone} />
                      </td>
                    )}
                    <td data-label="Address">
                      <CellValue value={row.address} />
                    </td>
                    <td data-label="Amount" className={`num ${amountClass(row.total, minimumAmount)}`}>
                      {formatCurrency(row.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={hidePhones ? 2 : 3}>Total</td>
                  <td data-label="Amount" className="num">
                    {formatCurrency(visibleContributionTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <p>{showAllMembers ? "No members found." : "No donations recorded."}</p>
          </div>
        )}
      </Section>

      <Section
        printId={sectionId("expenses")}
        tone="expense"
        title={<SectionTitle screen="Day-to-day Expenses" print="2. Day-to-day expenses" />}
        count={yearExpenseRows.length}
        actions={
          <ExportMenu
            onExportCsv={() =>
              exportToCsv(
                `${fileSlug}-expenses-${selectedYear}.csv`,
                expenseExportHeaders,
                expenseExportRows()
              )
            }
            onExportHtml={() =>
              exportToHtml(
                `${fileSlug}-expenses-${selectedYear}.html`,
                `${title} — Day-to-day Expenses`,
                expenseExportHeaders,
                expenseExportRows()
              )
            }
            onExportPdf={printPart("expenses")}
            onExportImage={imagePart("expenses")}
          />
        }
      >
        <PrintNote>Day-to-day expenses recorded for this event in {selectedYear}.</PrintNote>
        {yearExpenseRows.length > 0 ? (
          <div className="table-panel-scroll">
            <table className="data-table data-table-cards data-table-compact">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Date</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {yearExpenseRows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Item">{row.itemName ?? "—"}</td>
                    <td data-label="Date">{row.date ? formatDateOnly(row.date) : "—"}</td>
                    <td data-label="Amount" className="num">
                      {formatCurrency(row.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Total Day-to-day Expenses</td>
                  <td data-label="Amount" className="num">
                    {formatCurrency(totalExpenses)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <p>No expenses recorded.</p>
          </div>
        )}
      </Section>

      {yearBillRows.length > 0 && (
        <Section
          printId={sectionId("bills")}
          tone="bills"
          title={<SectionTitle screen="Bills" print="3. Bills" />}
          count={yearBillRows.length}
          actions={
            <ExportMenu
              onExportCsv={() =>
                exportToCsv(`${fileSlug}-bills-${selectedYear}.csv`, billExportHeaders, billExportRows())
              }
              onExportHtml={() =>
                exportToHtml(
                  `${fileSlug}-bills-${selectedYear}.html`,
                  `${title} — Bills`,
                  billExportHeaders,
                  billExportRows()
                )
              }
              onExportPdf={printPart("bills")}
              onExportImage={imagePart("bills")}
            />
          }
        >
          <PrintNote>Bills for this event, what has been paid and what is still owed.</PrintNote>
          <BillsTable
            rows={yearBillRows}
            showPayments={showBillPayments}
            onShowPaymentsChange={setShowBillPayments}
            totals={{ total: totalBills, paid: totalBillsPaid, due: totalBillsDue }}
          />
        </Section>
      )}
    </div>
  );
}
