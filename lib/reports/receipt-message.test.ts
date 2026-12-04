import { describe, expect, it } from "vitest";
import { amountInWords, buildReceiptMessage, receiptPurpose, receiptWhatsAppUrl } from "./receipt-message";

describe("amountInWords", () => {
  it("writes amounts the way a receipt does", () => {
    expect(amountInWords(200)).toBe("Rupees Two Hundred only");
    expect(amountInWords(1001)).toBe("Rupees One Thousand One only");
    expect(amountInWords(26089)).toBe("Rupees Twenty Six Thousand Eighty Nine only");
    expect(amountInWords(7600)).toBe("Rupees Seven Thousand Six Hundred only");
    expect(amountInWords(15)).toBe("Rupees Fifteen only");
  });

  it("uses lakh and crore", () => {
    expect(amountInWords(150000)).toBe("Rupees One Lakh Fifty Thousand only");
    expect(amountInWords(12345678)).toBe(
      "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight only"
    );
  });

  it("handles zero and paise", () => {
    expect(amountInWords(0)).toBe("Rupees Zero only");
    expect(amountInWords(100.4)).toBe("Rupees One Hundred only");
  });
});

describe("buildReceiptMessage", () => {
  const receipt = {
    number: "DR-000767",
    date: "2026-12-04",
    donor: "Mr. Seshathri (Illuminate Company)",
    purpose: "Abishegam",
    total: 200
  };

  it("lists the receipt's details and the link", () => {
    const message = buildReceiptMessage(receipt, "https://portal.example/s/ABC");
    expect(message).toContain("ரசீது எண் / Receipt: DR-000767");
    expect(message).toContain("பெயர் / Name: Mr. Seshathri (Illuminate Company)");
    expect(message).toContain("நோக்கம் / For: Abishegam");
    expect(message).toContain("₹200");
    expect(message).toContain("Date: 4 Dec 2026");
    expect(message.endsWith("https://portal.example/s/ABC")).toBe(true);
  });

  it("leaves the date out when there isn't one", () => {
    expect(buildReceiptMessage({ ...receipt, date: null }, "u")).not.toContain("Date:");
  });
});

describe("receiptWhatsAppUrl", () => {
  it("opens the donor's chat when the number is usable", () => {
    expect(receiptWhatsAppUrl("+91-9789686191", "Hi")).toBe("https://wa.me/919789686191?text=Hi");
  });

  it("falls back to WhatsApp's contact picker", () => {
    expect(receiptWhatsAppUrl(null, "Hi there")).toBe("https://wa.me/?text=Hi%20there");
    expect(receiptWhatsAppUrl("044 2345 6789", "Hi")).toBe("https://wa.me/?text=Hi");
  });
});

describe("receiptPurpose", () => {
  it("names the monthly donation item the way donors know it", () => {
    expect(receiptPurpose("Donations and/or Sponsorships")).toBe("Monthly Donations");
    expect(receiptPurpose(" donations AND/OR sponsorships ")).toBe("Monthly Donations");
  });

  it("leaves every other item alone", () => {
    expect(receiptPurpose("Abishegam")).toBe("Abishegam");
    expect(receiptPurpose("Donations")).toBe("Donations");
  });

  it("is used in the WhatsApp message", () => {
    const message = buildReceiptMessage(
      { number: "DR-1", date: null, donor: "A", purpose: "Donations and/or Sponsorships", total: 500 },
      "u"
    );
    expect(message).toContain("/ For: Monthly Donations");
  });
});
