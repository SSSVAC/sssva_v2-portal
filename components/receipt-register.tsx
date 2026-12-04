"use client";

import { useEffect, useMemo, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Printer, Search } from "lucide-react";
import { ReceiptShareButton } from "@/components/receipts/receipt-share-button";
import { formatCurrency, formatDateOnly } from "@/lib/format";
import { ExportMenu } from "@/components/ui/export-menu";
import { Section } from "@/components/ui/section";
import { FilterField, ReportToolbar } from "@/components/ui/report-toolbar";
import { useUrlParamSetter } from "@/lib/reports/use-url-param";
import {
  exportSectionsToCsv,
  exportSectionsToHtml,
  exportSectionToImage,
  printReportSection,
  type ExportSection
} from "@/lib/export";
import {
  checkNumbering,
  formatReceiptNumber,
  isCancelled,
  REGISTER_STATUS_LABELS,
  summariseRegister,
  toRanges,
  type RegisterRow,
  type RegisterStatus
} from "@/lib/reports/receipt-register";

type Props = {
  /** Every receipt, in register (number) order. */
  rows: RegisterRow[];
  /** Admins get a WhatsApp button per receipt. */
  canSend?: boolean;
  initialYear?: string;
  initialMonth?: string;
};

const REPORT_TITLE = "Receipt Register";
const PRINT_TARGET = "receipt-register";
const NUMBERING_PRINT_TARGET = "receipt-numbering";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const STATUS_PILL: Record<RegisterStatus, string> = {
  paid: "pill pill-success",
  partial: "pill pill-warning",
  unpaid: "pill pill-warning",
  void: "pill pill-neutral",
  draft: "pill pill-neutral",
  deleted: "pill pill-danger"
};

function rangeLabel([from, to]: [number, number]) {
  return from === to ? formatReceiptNumber(from) : `${formatReceiptNumber(from)} – ${formatReceiptNumber(to)}`;
}

function currentPeriod() {
  const now = new Date();
  return { year: String(now.getFullYear()), month: String(now.getMonth() + 1).padStart(2, "0") };
}

export function ReceiptRegister({ rows, canSend = false, initialYear, initialMonth }: Props) {
  const setUrlParams = useUrlParamSetter();
  const years = useMemo(
    () => [...new Set(rows.map((row) => row.date?.slice(0, 4)).filter((year): year is string => !!year))].sort().reverse(),
    [rows]
  );

  const [year, setYear] = useState(initialYear ?? currentPeriod().year);
  const [month, setMonth] = useState(initialMonth ?? (initialYear ? "all" : currentPeriod().month));
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(true);

  const periodLabel =
    year === "all" ? "All years" : month === "all" ? year : `${MONTH_NAMES[Number(month) - 1]} ${year}`;

  useEffect(() => {
    setUrlParams({ year, month: year === "all" ? null : month });
    document.title = `${REPORT_TITLE} (${periodLabel}) - SSSVA Portal`;
  }, [year, month, periodLabel, setUrlParams]);

  const periodRows = useMemo(() => {
    if (year === "all") return rows;
    const prefix = month === "all" ? year : `${year}-${month}`;
    return rows.filter((row) => row.date?.startsWith(prefix));
  }, [rows, year, month]);

  const searchedRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return periodRows;
    return periodRows.filter((row) =>
      [row.number, row.donor, row.purpose, row.note].some((value) => value?.toLowerCase().includes(query))
    );
  }, [periodRows, search]);

  const visibleRows = showCancelled ? searchedRows : searchedRows.filter((row) => !isCancelled(row.status));
  const summary = useMemo(() => summariseRegister(searchedRows), [searchedRows]);
  // Over every receipt, whatever the period: numbers follow entry order,
  // not receipt dates, so one month's receipts aren't a run of numbers.
  const numbering = useMemo(() => checkNumbering(rows), [rows]);
  const missingRanges = toRanges(numbering.missing);
  const numberingIssues = numbering.missing.length + numbering.deleted.length + numbering.voided.length + numbering.drafts.length;

  const fileSlug = `receipt-register-${year === "all" ? "all" : month === "all" ? year : `${year}-${month}`}`;

  const exportSections = (): ExportSection[] => [
    {
      title: `Receipt Register — ${periodLabel}`,
      headers: ["Receipt No", "Date", "Donor", "Purpose", "Details", "Amount", "Status"],
      rows: [
        ...visibleRows.map((row) => [
          row.number ?? "",
          row.date ? formatDateOnly(row.date) : "",
          row.donor,
          row.purpose,
          row.note ?? "",
          formatCurrency(row.total),
          REGISTER_STATUS_LABELS[row.status]
        ]),
        ["Total", "", `${summary.count} receipts`, "", "", formatCurrency(summary.amount), ""]
      ]
    },
    {
      title: `Totals by purpose — ${periodLabel}`,
      headers: ["Purpose", "Receipts", "Amount"],
      rows: [
        ...summary.byPurpose.map((entry) => [entry.purpose, String(entry.count), formatCurrency(entry.amount)]),
        ["Total", String(summary.count), formatCurrency(summary.amount)]
      ]
    },
    {
      title: "Numbering check — all receipts",
      headers: ["Receipt No", "Issue", "Date", "Donor", "Amount"],
      rows: [
        ...missingRanges.map((range) => [rangeLabel(range), "Not in the portal", "", "", ""]),
        ...[...numbering.deleted, ...numbering.voided, ...numbering.drafts].map((row) => [
          row.number ?? "",
          REGISTER_STATUS_LABELS[row.status],
          row.date ? formatDateOnly(row.date) : "",
          row.donor,
          formatCurrency(row.total)
        ])
      ]
    }
  ];

  return (
    <div className="stack">
      <ReportToolbar
        actions={
          <>
            {year !== "all" && (
              <Link
                className="btn btn-secondary no-print"
                href={`/receipts/print?year=${year}&month=${month}` as Route}
                title="Every valid receipt of this period, two to an A4 page"
              >
                <Printer size={15} />
                Print receipts
              </Link>
            )}
            <ExportMenu
              label="Export"
              onExportCsv={() => exportSectionsToCsv(`${fileSlug}.csv`, exportSections())}
              onExportHtml={() =>
                exportSectionsToHtml(`${fileSlug}.html`, `Receipt Register — ${periodLabel}`, exportSections())
              }
              onExportPdf={() => printReportSection(PRINT_TARGET)}
              onExportImage={() => exportSectionToImage(PRINT_TARGET, `${fileSlug}.png`)}
            />
          </>
        }
      >
        <FilterField label="Year">
          <select className="select" aria-label="Year" value={year} onChange={(event) => setYear(event.target.value)}>
            {years.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
            {!years.includes(year) && year !== "all" && <option value={year}>{year}</option>}
            <option value="all">All years</option>
          </select>
        </FilterField>

        <FilterField label="Month">
          <select
            className="select"
            aria-label="Month"
            value={year === "all" ? "all" : month}
            disabled={year === "all"}
            onChange={(event) => setMonth(event.target.value)}
          >
            <option value="all">Whole year</option>
            {MONTH_NAMES.map((name, index) => {
              const value = String(index + 1).padStart(2, "0");
              return (
                <option key={value} value={value}>
                  {name}
                </option>
              );
            })}
          </select>
        </FilterField>

        <div className="searchbox">
          <Search size={14} />
          <input
            className="input"
            type="search"
            value={search}
            placeholder="Search receipt no, donor or purpose…"
            aria-label="Search by receipt number, donor or purpose"
            onChange={(event) => setSearch(event.target.value)}
            style={{ paddingTop: 6, paddingBottom: 6 }}
          />
        </div>

        <label className="checkbox-row">
          <input type="checkbox" checked={showCancelled} onChange={(event) => setShowCancelled(event.target.checked)} />
          Show void, draft &amp; deleted
        </label>
      </ReportToolbar>

      <div className="metric-grid" aria-label={`Receipts for ${periodLabel}`}>
        <article className="metric-card" data-emphasis="lead">
          <div className="metric-head">
            <span>{periodLabel}</span>
          </div>
          <div className="metric-value">{formatCurrency(summary.amount)}</div>
          <div className="metric-sub">
            {summary.count} receipt{summary.count === 1 ? "" : "s"}
          </div>
        </article>
        {summary.outstanding > 0 && (
          <article className="metric-card">
            <div className="metric-head">
              <span>Not yet paid</span>
            </div>
            <div className="metric-value">{formatCurrency(summary.outstanding)}</div>
            <div className="metric-sub">Balance on unpaid receipts</div>
          </article>
        )}
        <article className="metric-card">
          <div className="metric-head">
            <span>Void, draft or deleted</span>
          </div>
          <div className="metric-value">{summary.cancelled}</div>
          <div className="metric-sub">Kept in the register, not in the total</div>
        </article>
      </div>

      <Section
        printId={PRINT_TARGET}
        defaultOpen
        title={`Receipt Register — ${periodLabel}`}
        count={visibleRows.length}
      >
        {visibleRows.length > 0 ? (
          <div className="table-panel-scroll">
            <table className="data-table data-table-cards data-table-compact">
              <thead>
                <tr>
                  <th>Receipt No</th>
                  <th>Date</th>
                  <th>Donor</th>
                  <th>Purpose</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  {canSend && <th className="no-print">Send</th>}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id} className={isCancelled(row.status) ? "register-row-cancelled" : undefined}>
                    <td data-label="Receipt No">
                      <Link href={`/receipts/${row.id}`}>{row.number ?? "—"}</Link>
                    </td>
                    <td data-label="Date">{row.date ? formatDateOnly(row.date) : "—"}</td>
                    <td data-label="Donor">{row.donor}</td>
                    <td data-label="Purpose" data-card-width="full">
                      {row.purpose}
                      {row.note && <span className="register-note">{row.note}</span>}
                    </td>
                    <td data-label="Amount" className="num register-amount">
                      {formatCurrency(row.total)}
                    </td>
                    <td data-label="Status">
                      <span className={STATUS_PILL[row.status]}>{REGISTER_STATUS_LABELS[row.status]}</span>
                    </td>
                    {canSend && (
                      <td data-label="Send" className="no-print">
                        {!isCancelled(row.status) && (
                          <ReceiptShareButton
                            id={row.id}
                            phone={row.phone}
                            receipt={{
                              number: row.number,
                              date: row.date,
                              donor: row.donor,
                              purpose: row.purpose,
                              total: row.total
                            }}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>
                    Total — {summary.count} receipt{summary.count === 1 ? "" : "s"}
                  </td>
                  <td className="num">{formatCurrency(summary.amount)}</td>
                  <td />
                  {canSend && <td className="no-print" />}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <p>No receipts for {periodLabel}.</p>
          </div>
        )}

        {summary.byPurpose.length > 0 && (
          <>
            <h3 className="register-subhead">Totals by purpose</h3>
            <div className="table-panel-scroll">
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Purpose</th>
                    <th className="num">Receipts</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.byPurpose.map((entry) => (
                    <tr key={entry.purpose}>
                      <td>{entry.purpose}</td>
                      <td className="num">{entry.count}</td>
                      <td className="num">{formatCurrency(entry.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="num">{summary.count}</td>
                    <td className="num">{formatCurrency(summary.amount)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Section>

      <Section
        printId={NUMBERING_PRINT_TARGET}
        defaultOpen={numberingIssues > 0}
        title="Numbering check — all receipts"
        count={numberingIssues}
      >
        <div className="register-numbering">
          {numbering.first === null || numbering.last === null ? (
            <p className="muted">No numbered receipts yet.</p>
          ) : (
            <p>
              Receipts {formatReceiptNumber(numbering.first)} to {formatReceiptNumber(numbering.last)}.{" "}
              {numberingIssues === 0
                ? "Every number is accounted for."
                : "These numbers are not ordinary paid or unpaid receipts:"}
            </p>
          )}

          {missingRanges.length > 0 && (
            <>
              <h3 className="register-subhead">Not in the portal ({numbering.missing.length})</h3>
              <p className="muted register-help">
                Deleted in Zoho before the portal ever synced them. Note the reason in your records.
              </p>
              <p className="register-ranges">{missingRanges.map(rangeLabel).join(", ")}</p>
            </>
          )}

          {(
            [
              ["deleted", numbering.deleted, "Deleted in Zoho after a sync. The portal keeps what they said."],
              ["void", numbering.voided, "Cancelled in Zoho and kept in the numbering."],
              ["draft", numbering.drafts, "Never completed. Finish or void them in Zoho."]
            ] as const
          ).map(([status, list, help]) =>
            list.length > 0 ? (
              <div key={status}>
                <h3 className="register-subhead">
                  {REGISTER_STATUS_LABELS[status]} ({list.length})
                </h3>
                <p className="muted register-help">{help}</p>
                <div className="table-panel-scroll">
                  <table className="data-table data-table-cards data-table-compact">
                    <thead>
                      <tr>
                        <th>Receipt No</th>
                        <th>Date</th>
                        <th>Donor</th>
                        <th>Purpose</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((row) => (
                        <tr key={row.id}>
                          <td data-label="Receipt No">{row.number ?? "—"}</td>
                          <td data-label="Date">{row.date ? formatDateOnly(row.date) : "—"}</td>
                          <td data-label="Donor">{row.donor}</td>
                          <td data-label="Purpose">{row.purpose}</td>
                          <td data-label="Amount" className="num">
                            {formatCurrency(row.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null
          )}
        </div>
      </Section>
    </div>
  );
}
