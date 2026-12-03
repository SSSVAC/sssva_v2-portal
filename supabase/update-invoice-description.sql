-- Adds zoho_invoices.item_description: the first line item's description,
-- kept for invoices from the catch-all "General" customer so event reports
-- can say what each General amount was. Safe to run more than once.
-- After running it, press "Sync now" on the Dashboard to fill it in.
alter table public.zoho_invoices
add column if not exists item_description text;
