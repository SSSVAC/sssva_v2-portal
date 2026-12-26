import {
  ABHISHEGAM_ITEM_NAMES,
  ARCHANAI_ITEM_NAMES,
  DONATION_ITEM_NAME,
  OTHERS_ITEM_NAMES,
  SPECIAL_FUNCTION_ITEM_NAMES,
  VARUSHABISHEGAM_ITEM_NAMES
} from "@/lib/reports/constants";

/**
 * The buckets the Monthly Report splits income into, and what each is
 * called on screen, in an export and in a WhatsApp message.
 *
 * Here rather than in the report component so the message builder can label
 * a category without importing the component that renders it.
 */
export type MonthlyIncomeCategory = "donations" | "archanai" | "abhishegam" | "specialFunction" | "others";

export const INCOME_CATEGORY_LABELS: Record<MonthlyIncomeCategory, string> = {
  donations: "Monthly Donations",
  archanai: "Archanai",
  abhishegam: "Abhishegam",
  specialFunction: "Special Function Fee",
  others: "Other Offerings"
};

export const INCOME_CATEGORY_ORDER: MonthlyIncomeCategory[] = [
  "donations",
  "archanai",
  "abhishegam",
  "specialFunction",
  "others"
];

function includesAny(normalized: string, names: string[]) {
  return names.some((name) => normalized.includes(name.toLowerCase()));
}

/**
 * Which Monthly Report bucket an invoice's item name falls in, or null for
 * income the report doesn't count (festivals, funds).
 *
 * Varushabishegam is ruled out first: "Varushabishegam" contains
 * "abishegam" and would otherwise be counted as regular Abhishegam. Then
 * Archanai and Abhishegam before the general donation match, since those
 * two names are unambiguous while the donation item name is a looser
 * catch-all.
 */
export function categorizeIncomeItemName(itemName: string | null): MonthlyIncomeCategory | null {
  if (!itemName) return null;
  const normalized = itemName.toLowerCase();

  if (includesAny(normalized, VARUSHABISHEGAM_ITEM_NAMES)) return null;
  if (includesAny(normalized, ARCHANAI_ITEM_NAMES)) return "archanai";
  if (includesAny(normalized, ABHISHEGAM_ITEM_NAMES)) return "abhishegam";
  if (includesAny(normalized, SPECIAL_FUNCTION_ITEM_NAMES)) return "specialFunction";
  if (normalized.includes(DONATION_ITEM_NAME.toLowerCase())) return "donations";
  if (includesAny(normalized, OTHERS_ITEM_NAMES)) return "others";

  return null;
}
