"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { formatCurrency } from "@/lib/format";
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
  OTHER_COLLECTIONS,
  type ContributionListRow,
  type OtherCollectionTotals
} from "@/lib/reports/monthly-contributions";

export type ContributionListMonth = { key: string; label: string };

type Props = {
  /** Oldest first; the newest is the default selection. */
  months: ContributionListMonth[];
  rows: ContributionListRow[];
  /** Archanai / Abishegam / Special Function Fee totals per month key. */
  otherCollections: Record<string, OtherCollectionTotals>;
  initialMonth?: string;
};

const REPORT_TITLE = "Monthly Contributions List";
const PRINT_TARGET = "monthly-contributions-list";

// Plain rows, not a table: on a phone each contribution is one name/address
// block with the amount alongside, no column headers to decode or scroll.
export function MonthlyContributionsList({ months, rows, otherCollections, initialMonth }: Props) {
  const setUrlParams = useUrlParamSetter();
  const [month, setMonth] = useState(initialMonth ?? months[months.length - 1]?.key ?? "");
  const [search, setSearch] = useState("");

  const monthLabel = months.find((option) => option.key === month)?.label ?? month;

  // Keep the month in the address bar so the page can be bookmarked, and in
  // the tab title, which the server only sets when the URL already has a month.
  useEffect(() => {
    if (!month) return;
    setUrlParams({ month });
    document.title = `${REPORT_TITLE} (${monthLabel}) - SSSVA Portal`;
  }, [month, monthLabel, setUrlParams]);

  const monthRows = useMemo(
    () =>
      rows
        .map((row) => ({ ...row, amount: row.amounts[month] ?? 0 }))
        .filter((row) => row.amount > 0),
    [rows, month]
  );

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return monthRows;
    return monthRows.filter(
      (row) =>
        row.memberName.toLowerCase().includes(query) ||
        (row.address ?? "").toLowerCase().includes(query)
    );
  }, [monthRows, search]);

  const total = visibleRows.reduce((sum, row) => sum + row.amount, 0);

  // Month totals, not per person, so the name search doesn't filter them.
  const otherRows = OTHER_COLLECTIONS.map((collection) => ({
    key: collection.key,
    label: collection.label,
    amount: otherCollections[month]?.[collection.key] ?? 0
  }));
  const otherTotal = otherRows.reduce((sum, row) => sum + row.amount, 0);
  const fileSlug = `monthly-contributions-${month}`;

  const exportSections = (): ExportSection[] => [
    {
      title: monthLabel,
      headers: ["Name", "Address", "Amount"],
      rows: [
        ...visibleRows.map((row) => [row.memberName, row.address ?? "", formatCurrency(row.amount)]),
        ["Total", "", formatCurrency(total)]
      ]
    },
    ...(otherTotal > 0
      ? [
          {
            title: `Archanai, Abishegam & Special Function Fee — ${monthLabel}`,
            headers: ["Collection", "Amount"],
            rows: [
              ...otherRows.map((row) => [row.label, formatCurrency(row.amount)]),
              ["Total", formatCurrency(otherTotal)]
            ]
          }
        ]
      : [])
  ];

  return (
    <div className="stack">
      <ReportToolbar
        actions={
          <ExportMenu
            label="Export"
            onExportCsv={() => exportSectionsToCsv(`${fileSlug}.csv`, exportSections())}
            onExportHtml={() =>
              exportSectionsToHtml(`${fileSlug}.html`, `Monthly Contributions — ${monthLabel}`, exportSections())
            }
            onExportPdf={() => printReportSection(PRINT_TARGET)}
            onExportImage={() => exportSectionToImage(PRINT_TARGET, `${fileSlug}.png`)}
          />
        }
      >
        <FilterField label="Month">
          <select
            className="select"
            aria-label="Month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          >
            {[...months].reverse().map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </FilterField>

        <div className="searchbox">
          <Search size={14} />
          <input
            className="input"
            type="search"
            value={search}
            placeholder="Search name or address…"
            aria-label="Search by name or address"
            onChange={(event) => setSearch(event.target.value)}
            style={{ paddingTop: 6, paddingBottom: 6 }}
          />
        </div>
      </ReportToolbar>

      <div className="metric-grid" aria-label={`Contributions for ${monthLabel}`}>
        <article className="metric-card" data-emphasis="lead">
          <div className="metric-head">
            <span>{monthLabel}</span>
          </div>
          <div className="metric-value">{formatCurrency(total)}</div>
          <div className="metric-sub">
            {visibleRows.length} contribution{visibleRows.length === 1 ? "" : "s"}
          </div>
        </article>
        <article className="metric-card">
          <div className="metric-head">
            <span>Archanai, Abishegam &amp; fees</span>
          </div>
          <div className="metric-value">{formatCurrency(otherTotal)}</div>
          <div className="metric-sub">Collected in {monthLabel}</div>
        </article>
      </div>

      <Section
        printId={PRINT_TARGET}
        defaultOpen
        title={`Contributions — ${monthLabel}`}
        count={visibleRows.length === monthRows.length ? monthRows.length : `${visibleRows.length} of ${monthRows.length}`}
      >
        {visibleRows.length > 0 ? (
          <ul className="contribution-list">
            {visibleRows.map((row) => (
              <li key={row.id} className="contribution-list-item">
                <div className="contribution-list-who">
                  <span className="contribution-list-name">{row.memberName}</span>
                  <span className="contribution-list-address">{row.address ?? "—"}</span>
                </div>
                <span className="contribution-list-amount">{formatCurrency(row.amount)}</span>
              </li>
            ))}
            <li className="contribution-list-item contribution-list-total">
              <span className="contribution-list-name">Total</span>
              <span className="contribution-list-amount">{formatCurrency(total)}</span>
            </li>
          </ul>
        ) : (
          <div className="empty-state">
            <p>No contributions recorded for {monthLabel}.</p>
          </div>
        )}

        {otherTotal > 0 && (
          <>
            <h3 className="contribution-list-subhead">Archanai, Abishegam &amp; Special Function Fee</h3>
            <ul className="contribution-list">
              {otherRows.map((row) => (
                <li key={row.key} className="contribution-list-item">
                  <span className="contribution-list-name">{row.label}</span>
                  <span className="contribution-list-amount">{formatCurrency(row.amount)}</span>
                </li>
              ))}
              <li className="contribution-list-item contribution-list-total">
                <span className="contribution-list-name">Total</span>
                <span className="contribution-list-amount">{formatCurrency(otherTotal)}</span>
              </li>
            </ul>
          </>
        )}
      </Section>
    </div>
  );
}
