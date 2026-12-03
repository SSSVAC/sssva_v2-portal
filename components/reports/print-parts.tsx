"use client";

import { useEffect, type ReactNode } from "react";

// Pieces shared by the reports whose printed copy goes to the whole group
// (Monthly Report, event fund reports). A report opts into the plain paper
// layout by rendering a `.print-summary` box: the print CSS keys off it to
// hide the dashboard tiles, page description and notes footer.

/**
 * A section title with a plainer, numbered wording for the printed copy,
 * which goes to the whole group rather than to the people who keep the
 * accounts. The screen keeps the short label staff already know.
 */
export function SectionTitle({ screen, print }: { screen: string; print: string }) {
  return (
    <>
      <span className="screen-only">{screen}</span>
      <span className="print-only">{print}</span>
    </>
  );
}

/** One plain sentence under a section heading, on paper only. */
export function PrintNote({ children }: { children: ReactNode }) {
  return <p className="print-only print-section-note">{children}</p>;
}

/**
 * Puts the period on the printed title ("Monthly Report — November 2026")
 * through a CSS variable, because the <h1> belongs to the server-rendered
 * page header. While printing, the document title — which browsers use as
 * the PDF's file name — becomes `documentTitle`.
 */
export function usePrintPeriod(periodLabel: string, documentTitle: string) {
  useEffect(() => {
    if (!periodLabel) return;
    document.body.style.setProperty("--print-period", `" — ${periodLabel}"`);

    let previousTitle: string | null = null;
    const beforePrint = () => {
      previousTitle = document.title;
      document.title = documentTitle;
    };
    const afterPrint = () => {
      if (previousTitle !== null) document.title = previousTitle;
      previousTitle = null;
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);

    return () => {
      document.body.style.removeProperty("--print-period");
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, [periodLabel, documentTitle]);
}
