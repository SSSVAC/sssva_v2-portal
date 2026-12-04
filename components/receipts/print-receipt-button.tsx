"use client";

import { Printer } from "lucide-react";

/** Prints the receipt, or saves it as a PDF from the print dialog. */
export function PrintReceiptButton() {
  return (
    <button type="button" className="btn btn-secondary no-print" onClick={() => window.print()}>
      <Printer size={15} />
      Print / Save PDF
    </button>
  );
}
