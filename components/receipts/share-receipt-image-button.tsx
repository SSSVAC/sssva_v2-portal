"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { useToast } from "@/components/toast";
import { receiptWhatsAppUrl } from "@/lib/reports/receipt-message";

type ShareReceiptImageButtonProps = {
  /** The receipt card's data-print-id. */
  target: string;
  number: string | null;
  /** The donor's phone, staff only: opens their chat on a computer. */
  phone?: string | null;
};

async function receiptImage(target: string) {
  const element = document.querySelector<HTMLElement>(`[data-print-id="${target}"]`);
  if (!element) throw new Error("Receipt not found on the page.");
  const { toBlob } = await import("html-to-image");

  // The image is a paper receipt, so it is always drawn in the light theme.
  // html-to-image copies each element's computed colours, so a viewer in
  // dark mode would otherwise get pale text on the white background. Switch
  // the page to light for the capture, then put back whatever it was.
  const root = document.documentElement;
  const theme = root.getAttribute("data-theme");
  root.setAttribute("data-theme", "light");
  try {
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const blob = await toBlob(element, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      cacheBust: true,
      width,
      height,
      // The card is centred with auto margins. Copied into the image, that
      // margin pushes it off the right edge, so draw it flush.
      style: { margin: "0", maxWidth: "none", boxShadow: "none" }
    });
    if (!blob) throw new Error("Could not make the receipt image.");
    return blob;
  } finally {
    if (theme === null) root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
  }
}

/**
 * Sends the receipt itself, as a picture, to WhatsApp: no link to open.
 *
 * On a phone it uses the share sheet with the image attached, so the donor
 * gets the receipt in the chat. A computer's browser can't hand a file to
 * WhatsApp, so there the image is downloaded and WhatsApp opens (in the
 * donor's chat when their number is known) to attach it.
 */
export function ShareReceiptImageButton({ target, number, phone }: ShareReceiptImageButtonProps) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const name = `Receipt ${number ?? ""}`.trim();
  const caption = `🙏 ${name} · நன்கொடை ரசீது / Donation receipt`;

  async function share() {
    setBusy(true);
    try {
      const blob = await receiptImage(target);
      const file = new File([blob], `${name.replace(/\s+/g, "-")}.png`, { type: "image/png" });

      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: name, text: caption });
        } catch (error) {
          // Closing the share sheet isn't an error worth reporting.
          if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      window.open(receiptWhatsAppUrl(phone, caption), "_blank", "noopener,noreferrer");
      showToast("Receipt image downloaded. Attach it in the WhatsApp chat that opened.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not share the receipt.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className="btn no-print" disabled={busy} onClick={() => void share()}>
      <MessageCircle size={15} />
      {busy ? "Preparing…" : "Share on WhatsApp"}
    </button>
  );
}
