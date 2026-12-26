"use client";

import { useEffect, useMemo, useState } from "react";
import { formatCurrency, formatDateOnly } from "@/lib/format";
import { ExportMenu } from "@/components/ui/export-menu";
import { Section } from "@/components/ui/section";
import { FilterField, ReportToolbar } from "@/components/ui/report-toolbar";
import {
  exportToCsv,
  exportToHtml,
  exportSectionsToCsv,
  exportSectionsToHtml,
  exportSectionToImage,
  printReportSection,
  shareOrCopyText,
  type ExportCell,
  type ExportSection
} from "@/lib/export";
import { useUrlParamSetter } from "@/lib/reports/use-url-param";
import type { DonationMonth } from "@/components/monthly-donations-report";
import { BillsTable } from "@/components/reports/bills-table";
import { paymentExportRows, type BillPaymentRow } from "@/lib/reports/bill-payments";
import { INCOME_CATEGORY_LABELS, type MonthlyIncomeCategory } from "@/lib/reports/monthly-income";
import type { MonthBalance } from "@/lib/reports/account-balances";
import { buildMonthlyReportMessage } from "@/lib/reports/monthly-report-message";
import { useToast } from "@/components/toast";
import { PrintNote, SectionTitle, usePrintPeriod } from "@/components/reports/print-parts";

export type { MonthlyIncomeCategory };

export type MonthlyIncomeRow = {
  date: string;
  total: number;
  category: MonthlyIncomeCategory;
  customerName: string | null;
};

export type MonthlyExpenseRow = {
  id: string;
  itemName: string | null;
  accountName: string | null;
  date: string | null;
  total: number;
};

export type MonthlyBillRow = {
  id: string;
  number: string | null;
  vendorName: string | null;
  /** What the bill was for — Zoho's line item, shown beside the vendor. */
  itemName?: string | null;
  accountName: string | null;
  date: string | null;
  total: number;
  balance: number;
  /** Individual Zoho payments applied to this bill. */
  payments?: BillPaymentRow[];
};

type MonthlyReportProps = {
  months: DonationMonth[];
  incomeRows: MonthlyIncomeRow[];
  expenseRows: MonthlyExpenseRow[];
  billRows: MonthlyBillRow[];
  /** Bank and cash balances by month; empty for guests and unsynced months. */
  balances: Record<string, MonthBalance>;
  initialMonth?: string;
};

function sumTotals<T extends { total: number }>(rows: T[]) {
  return rows.reduce((sum, row) => sum + row.total, 0);
}

function longMonthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  if (!year || !month) return key;
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function buildDonorRowsForCategory(rows: MonthlyIncomeRow[], category: MonthlyIncomeCategory) {
  const byName = new Map<string, { total: number; dates: Set<string> }>();

  rows
    .filter((row) => row.category === category)
    .forEach((row) => {
      const name = row.customerName?.trim() || "Unknown";
      const entry = byName.get(name) ?? { total: 0, dates: new Set<string>() };
      entry.total += row.total;
      entry.dates.add(row.date);
      byName.set(name, entry);
    });

  return Array.from(byName.entries())
    .map(([donorName, { total, dates }]) => ({
      donorName,
      total,
      // A donor can give more than once in a month; list every date received.
      dateReceived: Array.from(dates)
        .sort()
        .map((date) => formatDateOnly(date))
        .join(", ")
    }))
    .sort((a, b) => a.donorName.localeCompare(b.donorName));
}

export function MonthlyReport({
  months,
  incomeRows,
  expenseRows,
  billRows,
  balances,
  initialMonth
}: MonthlyReportProps) {
  const defaultMonth = months.length > 0 ? months[months.length - 1].key : "";
  const [selectedMonth, setSelectedMonth] = useState(initialMonth ?? defaultMonth);
  const [showBillPayments, setShowBillPayments] = useState(false);
  const setUrlParams = useUrlParamSetter();
  const { showToast } = useToast();

  const selectedMonthLabel = months.find((month) => month.key === selectedMonth)?.label ?? selectedMonth;

  // Keep the month in the address bar from the first render, not only after
  // the picker changes, so the page's share link knows which month to pin.
  useEffect(() => {
    if (selectedMonth) setUrlParams({ month: selectedMonth });
    // Only on mount; later changes go through handleMonthChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const printMonthLabel = selectedMonth ? longMonthLabel(selectedMonth) : "";
  usePrintPeriod(printMonthLabel, `Monthly Report - ${printMonthLabel}`);

  const handleMonthChange = (month: string) => {
    setSelectedMonth(month);
    setUrlParams({ month });
  };

  const monthIncomeRows = useMemo(
    () => incomeRows.filter((row) => row.date.slice(0, 7) === selectedMonth),
    [incomeRows, selectedMonth]
  );
  const monthExpenseRows = useMemo(
    () => expenseRows.filter((row) => (row.date ?? "").slice(0, 7) === selectedMonth),
    [expenseRows, selectedMonth]
  );
  const monthBillRows = useMemo(
    () => billRows.filter((row) => (row.date ?? "").slice(0, 7) === selectedMonth),
    [billRows, selectedMonth]
  );

  const totalDonations = sumTotals(monthIncomeRows.filter((row) => row.category === "donations"));
  const totalArchanai = sumTotals(monthIncomeRows.filter((row) => row.category === "archanai"));
  const totalAbhishegam = sumTotals(monthIncomeRows.filter((row) => row.category === "abhishegam"));
  const totalSpecialFunction = sumTotals(monthIncomeRows.filter((row) => row.category === "specialFunction"));
  const totalOthers = sumTotals(monthIncomeRows.filter((row) => row.category === "others"));
  const totalReceived = totalDonations + totalArchanai + totalAbhishegam + totalSpecialFunction + totalOthers;

  const totalExpenses = sumTotals(monthExpenseRows);
  const totalBills = sumTotals(monthBillRows);
  const totalBillsDue = monthBillRows.reduce((sum, row) => sum + row.balance, 0);
  const totalBillsPaid = totalBills - totalBillsDue;
  const totalSpends = totalExpenses + totalBills;

  const balance = totalReceived - totalSpends;

  const bankAndCash = balances[selectedMonth];
  const closingLabel = bankAndCash?.inProgress ? "Balance so far" : "Closing balance";

  const donationDonorRows = useMemo(() => buildDonorRowsForCategory(monthIncomeRows, "donations"), [monthIncomeRows]);
  const othersDonorRows = useMemo(() => buildDonorRowsForCategory(monthIncomeRows, "others"), [monthIncomeRows]);

  const metricsExportHeaders = ["Summary", "Amount"];
  const metricsExportRows = () => [
    ["Total Donations", formatCurrency(totalReceived)],
    ["Total Expenses", formatCurrency(totalSpends)],
    ["Balance", formatCurrency(balance)],
    ["Monthly Donations", formatCurrency(totalDonations)],
    ["Archanai", formatCurrency(totalArchanai)],
    ["Abhishegam", formatCurrency(totalAbhishegam)],
    ["Special Function Fee", formatCurrency(totalSpecialFunction)],
    ["Other Offerings", formatCurrency(totalOthers)],
    ["Day-to-day Expenses", formatCurrency(totalExpenses)],
    ["Bills", formatCurrency(totalBills)],
    ["Bills paid", formatCurrency(totalBillsPaid)],
    ["Bills still to be paid", formatCurrency(totalBillsDue)],
    ...(bankAndCash
      ? [
          ["Bank & Cash — Opening balance", formatCurrency(bankAndCash.opening)],
          [`Bank & Cash — ${closingLabel}`, formatCurrency(bankAndCash.closing)]
        ]
      : [])
  ];

  const incomeExportHeaders = ["Type", "Amount"];
  const incomeExportRows = () => [
    ["Monthly Donations", formatCurrency(totalDonations)],
    ["Archanai", formatCurrency(totalArchanai)],
    ["Abhishegam", formatCurrency(totalAbhishegam)],
    ["Special Function Fee", formatCurrency(totalSpecialFunction)],
    ["Other Offerings", formatCurrency(totalOthers)],
    ["Total Donations", formatCurrency(totalReceived)]
  ];

  const donationDonorExportHeaders = ["Donor", "Date Received", "Amount"];
  const donationDonorExportRows = () => [
    ...donationDonorRows.map((row) => [row.donorName, row.dateReceived, formatCurrency(row.total)]),
    ["Total", "", formatCurrency(totalDonations)]
  ];

  const othersDonorExportHeaders = ["Donor", "Date Received", "Amount"];
  const othersDonorExportRows = () => [
    ...othersDonorRows.map((row) => [row.donorName, row.dateReceived, formatCurrency(row.total)]),
    ["Total", "", formatCurrency(totalOthers)]
  ];

  const expenseExportHeaders = ["Item", "Type", "Date", "Amount"];
  const expenseExportRows = () =>
    monthExpenseRows.map((row) => [
      row.itemName ?? "",
      row.accountName ?? "",
      row.date ? formatDateOnly(row.date) : "",
      formatCurrency(row.total)
    ]);

  const billExportHeaders = ["Bill #", "Shop / Person", "Item", "Type", "Date", "Total", "Paid", "To Pay"];
  // The export mirrors what's on screen: with the breakdown showing, each
  // bill's payments follow it as indented rows.
  const billExportRows = (): ExportCell[][] =>
    monthBillRows.flatMap((row) => [
      [
        row.number ?? "",
        row.vendorName ?? "",
        row.itemName ?? "",
        row.accountName ?? "",
        row.date ? formatDateOnly(row.date) : "",
        formatCurrency(row.total),
        formatCurrency(row.total - row.balance),
        { value: formatCurrency(row.balance), highlight: row.balance > 0 ? "danger" : "success" } as ExportCell
      ],
      ...(showBillPayments ? paymentExportRows(row.payments ?? [], 8, 6) : [])
    ]);

  // The month's accounts as a message for the temple group: the same rows
  // the page is showing, summed in one place so the two can't disagree.
  const whatsAppMessage = () =>
    buildMonthlyReportMessage({
      monthLabel: selectedMonthLabel,
      incomeRows: monthIncomeRows,
      expenseRows: monthExpenseRows,
      billRows: monthBillRows,
      bankAndCash
    });

  const shareWhatsApp = async () => {
    const result = await shareOrCopyText(`Monthly Report — ${selectedMonthLabel}`, whatsAppMessage());
    if (result === "copied") {
      showToast("Message copied — paste it into WhatsApp.", "success");
    }
  };

  const exportPdf = () => printReportSection("monthly-report");
  const exportImage = () => exportSectionToImage("monthly-report", `monthly-report-${selectedMonth}.png`);

  // Each section is addressable on its own, so its export menu covers that
  // section rather than the whole report.
  const sectionId = (part: string) => `monthly-report-${part}`;
  // "Other offerings" and "Bills" drop out entirely in a month with no
  // entries, so the printed numbering follows whatever is shown.
  const expensesNumber = othersDonorRows.length > 0 ? 4 : 3;
  const printPart = (part: string) => () => printReportSection(sectionId(part));
  const imagePart = (part: string) => () =>
    exportSectionToImage(sectionId(part), `monthly-report-${part}-${selectedMonth}.png`);

  const fullReportTitle = `Monthly Report — ${selectedMonthLabel}`;
  const fullReportSections = (): ExportSection[] => [
    { title: "Summary", headers: metricsExportHeaders, rows: metricsExportRows() },
    { title: "Donations & Offerings", headers: incomeExportHeaders, rows: incomeExportRows() },
    { title: "Monthly Donations — Who Gave", headers: donationDonorExportHeaders, rows: donationDonorExportRows() },
    { title: "Other Offerings — Who Gave", headers: othersDonorExportHeaders, rows: othersDonorExportRows() },
    { title: "Day-to-day Expenses", headers: expenseExportHeaders, rows: expenseExportRows() },
    { title: "Bills", headers: billExportHeaders, rows: billExportRows() }
  ];

  return (
    <div className="stack">
      <ReportToolbar
        actions={
          <ExportMenu
            label="Export report"
            onExportCsv={() => exportSectionsToCsv(`monthly-report-${selectedMonth}.csv`, fullReportSections())}
            onExportHtml={() =>
              exportSectionsToHtml(
                `monthly-report-${selectedMonth}.html`,
                fullReportTitle,
                fullReportSections()
              )
            }
            onExportPdf={exportPdf}
            onExportImage={exportImage}
            onShareWhatsAppText={shareWhatsApp}
          />
        }
      >
        <FilterField label="Month">
          <select
            id="monthly-report-month"
            className="select"
            aria-label="Month"
            value={selectedMonth}
            onChange={(event) => handleMonthChange(event.target.value)}
          >
            {[...months].reverse().map((month) => (
              <option key={month.key} value={month.key}>
                {month.label}
              </option>
            ))}
          </select>
        </FilterField>
        <span className="muted">{selectedMonthLabel}</span>
      </ReportToolbar>

      {/* Paper-only: the printed copy goes to the whole group, so it opens
          with the month and four plain sentences instead of the dashboard
          tiles. Kept when a single section is printed, so every page still
          says which month it is (see the scoping rule in globals.css). */}
      <div className="print-summary" aria-hidden="true">
        <div className="print-summary-head">
          Summary for <strong>{longMonthLabel(selectedMonth)}</strong>
        </div>
        <table className="print-summary-table">
          <tbody>
            <tr data-tone="income">
              <th>Donations</th>
              <td>Monthly donations, Archanai, Abhishegam and other offerings</td>
              <td className="num">{formatCurrency(totalReceived)}</td>
            </tr>
            <tr data-tone="expense">
              <th>Expenses</th>
              <td>
                Day-to-day {formatCurrency(totalExpenses)} + bills {formatCurrency(totalBills)}
              </td>
              <td className="num">{formatCurrency(totalSpends)}</td>
            </tr>
            <tr data-tone={balance >= 0 ? "income" : "expense"} className="print-summary-balance">
              <th>Balance this month</th>
              <td>Donations minus expenses</td>
              <td className="num">{formatCurrency(balance)}</td>
            </tr>
            <tr data-tone="bills">
              <th>Bills still to be paid</th>
              <td>
                {totalBills === 0
                  ? "No bills this month"
                  : `${formatCurrency(totalBillsPaid)} paid of ${formatCurrency(totalBills)} billed`}
              </td>
              <td className="num">{formatCurrency(totalBillsDue)}</td>
            </tr>
            {bankAndCash && (
              <>
                <tr data-tone="detail">
                  <th>Bank and cash at the start</th>
                  <td>Opening balance, all temple funds together</td>
                  <td className="num">{formatCurrency(bankAndCash.opening)}</td>
                </tr>
                <tr data-tone="detail">
                  <th>{bankAndCash.inProgress ? "Bank and cash so far" : "Bank and cash at the end"}</th>
                  <td>{closingLabel}, including festival and statue funds</td>
                  <td className="num">{formatCurrency(bankAndCash.closing)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Donations lead the row; Bills to Pay is the only figure that can be in
          a bad state, so it is the only tile that ever takes a colour. */}
      <div className="metric-grid" aria-label="Monthly report summary">
        <article className="metric-card" data-emphasis="lead" data-tone="income">
          <div className="metric-head">
            <span>Total Donations</span>
          </div>
          <div className="metric-value">{formatCurrency(totalReceived)}</div>
          <div className="metric-sub">Monthly Donations, Archanai, Abhishegam &amp; other offerings</div>
        </article>
        <article className="metric-card" data-tone="expense">
          <div className="metric-head">
            <span>Total Expenses</span>
          </div>
          <div className="metric-value">{formatCurrency(totalSpends)}</div>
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

      {/* Actual money held, which moves with every fund and with when bills
          are paid, so it is kept apart from the figures above rather than
          shown as if they added up to it. */}
      {bankAndCash && (
        <div className="metric-grid" aria-label="Bank and cash balances">
          <article className="metric-card" data-tone="detail">
            <div className="metric-head">
              <span>Opening balance</span>
            </div>
            <div className="metric-value">{formatCurrency(bankAndCash.opening)}</div>
            <div className="metric-sub">Bank &amp; cash at the start of the month, all funds</div>
          </article>
          <article className="metric-card" data-tone="detail">
            <div className="metric-head">
              <span>{closingLabel}</span>
            </div>
            <div className="metric-value">{formatCurrency(bankAndCash.closing)}</div>
            <div className="metric-sub">
              {bankAndCash.inProgress ? "Bank & cash as of the last sync, all funds" : "Bank & cash at the end of the month, all funds"}
            </div>
          </article>
        </div>
      )}

      {/* Which account holds what is for whoever keeps the books, so it
          stays off the printed copy and the shared image. */}
      {bankAndCash && bankAndCash.accounts.length > 0 && (
        <div className="no-print">
          <Section title="Bank & cash by account" count={bankAndCash.accounts.length}>
            <div className="table-panel-scroll">
              <table className="data-table data-table-cards data-table-compact">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th className="num">Opening balance</th>
                    <th className="num">{closingLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {bankAndCash.accounts.map((account) => (
                    <tr key={account.id}>
                      <td>{account.name}</td>
                      <td data-label="Opening balance" className="num">
                        {formatCurrency(account.opening)}
                      </td>
                      <td data-label={closingLabel} className="num">
                        {formatCurrency(account.closing)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td data-label="Opening balance" className="num">
                      {formatCurrency(bankAndCash.opening)}
                    </td>
                    <td data-label={closingLabel} className="num">
                      {formatCurrency(bankAndCash.closing)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="muted section-body-pad">
              Covers every fund, and counts money when it is received or paid. It will not equal Total Donations minus
              Total Expenses, which leaves out festival and statue funds and counts bills when they are raised.
            </p>
          </Section>
        </div>
      )}

      <Section
        printId={sectionId("offerings")}
        tone="income"
        title={<SectionTitle screen="Donations & Offerings" print="1. Donations and offerings" />}
        actions={
          <ExportMenu
            onExportCsv={() =>
              exportToCsv(
                `monthly-report-offerings-${selectedMonth}.csv`,
                incomeExportHeaders,
                incomeExportRows()
              )
            }
            onExportHtml={() =>
              exportToHtml(
                `monthly-report-offerings-${selectedMonth}.html`,
                "Monthly Report — Donations & Offerings",
                incomeExportHeaders,
                incomeExportRows()
              )
            }
            onExportPdf={printPart("offerings")}
            onExportImage={imagePart("offerings")}
          />
        }
      >
        <PrintNote>What the temple received this month, grouped by type of offering.</PrintNote>
        <div className="table-panel-scroll">
          <table className="data-table data-table-cards data-table-compact">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr className={totalDonations === 0 ? "print-hide" : undefined}>
                <td>{INCOME_CATEGORY_LABELS.donations}</td>
                <td data-label="Amount" className="num">
                  {formatCurrency(totalDonations)}
                </td>
              </tr>
              <tr className={totalArchanai === 0 ? "print-hide" : undefined}>
                <td>{INCOME_CATEGORY_LABELS.archanai}</td>
                <td data-label="Amount" className="num">
                  {formatCurrency(totalArchanai)}
                </td>
              </tr>
              <tr className={totalAbhishegam === 0 ? "print-hide" : undefined}>
                <td>{INCOME_CATEGORY_LABELS.abhishegam}</td>
                <td data-label="Amount" className="num">
                  {formatCurrency(totalAbhishegam)}
                </td>
              </tr>
              <tr className={totalSpecialFunction === 0 ? "print-hide" : undefined}>
                <td>{INCOME_CATEGORY_LABELS.specialFunction}</td>
                <td data-label="Amount" className="num">
                  {formatCurrency(totalSpecialFunction)}
                </td>
              </tr>
              <tr className={totalOthers === 0 ? "print-hide" : undefined}>
                <td>{INCOME_CATEGORY_LABELS.others}</td>
                <td data-label="Amount" className="num">
                  {formatCurrency(totalOthers)}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>Total Donations</td>
                <td data-label="Amount" className="num">
                  {formatCurrency(totalReceived)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      <Section
        printId={sectionId("donations")}
        tone="detail"
        title={<SectionTitle screen="Monthly Donations — Who Gave" print="2. Monthly donations — who gave" />}
        count={donationDonorRows.length}
        actions={
          <ExportMenu
            onExportCsv={() =>
              exportToCsv(
                `monthly-report-donations-${selectedMonth}.csv`,
                donationDonorExportHeaders,
                donationDonorExportRows()
              )
            }
            onExportHtml={() =>
              exportToHtml(
                `monthly-report-donations-${selectedMonth}.html`,
                "Monthly Report — Monthly Donations",
                donationDonorExportHeaders,
                donationDonorExportRows()
              )
            }
            onExportPdf={printPart("donations")}
            onExportImage={imagePart("donations")}
          />
        }
      >
        <PrintNote>Each donor&apos;s monthly donation and the date it was received.</PrintNote>
        {donationDonorRows.length > 0 ? (
          <div className="table-panel-scroll">
            <table className="data-table data-table-cards data-table-compact">
              <thead>
                <tr>
                  <th>Donor</th>
                  <th>Date Received</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {donationDonorRows.map((row) => (
                  <tr key={row.donorName}>
                    <td>{row.donorName}</td>
                    <td data-label="Date Received">{row.dateReceived}</td>
                    <td data-label="Amount" className="num">
                      {formatCurrency(row.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Total</td>
                  <td data-label="Amount" className="num">
                    {formatCurrency(totalDonations)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <p>No monthly donations recorded for this month.</p>
          </div>
        )}
      </Section>

      {othersDonorRows.length > 0 && (
        <Section
          printId={sectionId("others")}
          tone="detail"
          title={<SectionTitle screen="Other Offerings — Who Gave" print="3. Other offerings — who gave" />}
          count={othersDonorRows.length}
          actions={
            <ExportMenu
              onExportCsv={() =>
                exportToCsv(
                  `monthly-report-others-${selectedMonth}.csv`,
                  othersDonorExportHeaders,
                  othersDonorExportRows()
                )
              }
              onExportHtml={() =>
                exportToHtml(
                  `monthly-report-others-${selectedMonth}.html`,
                  "Monthly Report — Other Offerings",
                  othersDonorExportHeaders,
                  othersDonorExportRows()
                )
              }
              onExportPdf={printPart("others")}
              onExportImage={imagePart("others")}
            />
          }
        >
          <PrintNote>Offerings outside the regular categories, by person.</PrintNote>
          <div className="table-panel-scroll">
            <table className="data-table data-table-cards data-table-compact">
              <thead>
                <tr>
                  <th>Donor</th>
                  <th>Date Received</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {othersDonorRows.map((row) => (
                  <tr key={row.donorName}>
                    <td>{row.donorName}</td>
                    <td data-label="Date Received">{row.dateReceived}</td>
                    <td data-label="Amount" className="num">
                      {formatCurrency(row.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Total</td>
                  <td data-label="Amount" className="num">
                    {formatCurrency(totalOthers)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Section>
      )}

      <Section
        printId={sectionId("expenses")}
        tone="expense"
        title={<SectionTitle screen="Day-to-day Expenses" print={`${expensesNumber}. Day-to-day expenses`} />}
        count={monthExpenseRows.length}
        actions={
          <ExportMenu
            onExportCsv={() =>
              exportToCsv(
                `monthly-report-expenses-${selectedMonth}.csv`,
                expenseExportHeaders,
                expenseExportRows()
              )
            }
            onExportHtml={() =>
              exportToHtml(
                `monthly-report-expenses-${selectedMonth}.html`,
                "Monthly Report — Day-to-day Expenses",
                expenseExportHeaders,
                expenseExportRows()
              )
            }
            onExportPdf={printPart("expenses")}
            onExportImage={imagePart("expenses")}
          />
        }
      >
        <PrintNote>Day-to-day expenses recorded this month.</PrintNote>
        {monthExpenseRows.length > 0 ? (
          <div className="table-panel-scroll">
            <table className="data-table data-table-cards data-table-compact">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {monthExpenseRows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Item">{row.itemName ?? "—"}</td>
                    <td data-label="Type">{row.accountName ?? "—"}</td>
                    <td data-label="Date">{row.date ? formatDateOnly(row.date) : "—"}</td>
                    <td data-label="Amount" className="num">
                      {formatCurrency(row.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Total Day-to-day Expenses</td>
                  <td data-label="Amount" className="num">
                    {formatCurrency(totalExpenses)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <p>No expenses recorded for this month.</p>
          </div>
        )}
      </Section>

      {monthBillRows.length > 0 && (
        <Section
          printId={sectionId("bills")}
          tone="bills"
          title={<SectionTitle screen="Bills" print={`${expensesNumber + 1}. Bills`} />}
          count={monthBillRows.length}
          actions={
            <ExportMenu
              onExportCsv={() =>
                exportToCsv(`monthly-report-bills-${selectedMonth}.csv`, billExportHeaders, billExportRows())
              }
              onExportHtml={() =>
                exportToHtml(
                  `monthly-report-bills-${selectedMonth}.html`,
                  "Monthly Report — Bills",
                  billExportHeaders,
                  billExportRows()
                )
              }
              onExportPdf={printPart("bills")}
              onExportImage={imagePart("bills")}
            />
          }
        >
          <PrintNote>Bills dated this month, what has been paid and what is still owed.</PrintNote>
          <BillsTable
            rows={monthBillRows}
            showAccount
            showPayments={showBillPayments}
            onShowPaymentsChange={setShowBillPayments}
            totals={{ total: totalBills, paid: totalBillsPaid, due: totalBillsDue }}
          />
        </Section>
      )}
    </div>
  );
}
