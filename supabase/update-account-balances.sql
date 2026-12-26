-- Adds zoho_account_months: how much each Zoho bank/cash account moved in
-- each month, so the Monthly Report can show opening and closing balances.
-- Safe to run more than once.
-- After running it, press "Sync now" on the Dashboard to fill it in.
create table if not exists public.zoho_account_months (
  account_id text not null,
  account_name text not null,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  net_change numeric(14, 2) not null default 0,
  opening_entry numeric(14, 2) not null default 0,
  synced_at timestamptz not null default now(),
  primary key (account_id, month)
);

alter table public.zoho_account_months enable row level security;

drop policy if exists "Authenticated users can read account months" on public.zoho_account_months;
create policy "Authenticated users can read account months"
on public.zoho_account_months for select
to authenticated
using (true);
