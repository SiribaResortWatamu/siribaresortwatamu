-- Payment ledger: one row per payment received against a booking, so a deposit
-- and the later balance are both kept (bookings.amount_paid used to be a bare
-- running total that only remembered the last payment's method and reference).
--
-- bookings.amount_paid stays as the sum of the ledger, kept up to date by a
-- trigger, so balance, payment_status and the dashboard keep working unchanged.
create table if not exists booking_payments (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings(id) on delete cascade,
  amount      numeric(12,2) not null check (amount > 0),
  kind        text not null default 'balance' check (kind in ('deposit','balance','full')),
  method      text,
  reference   text,
  paid_on     date not null default current_date,
  notes       text,
  created_at  timestamptz not null default now()
);

create index if not exists booking_payments_booking_idx
  on booking_payments (booking_id, paid_on, created_at);

alter table booking_payments enable row level security;

-- Carry over what has already been recorded as a single opening entry.
insert into booking_payments (booking_id, amount, kind, method, reference, paid_on, notes)
select id,
       amount_paid,
       case when amount_paid >= total_snapshot then 'full' else 'deposit' end,
       payment_method,
       payment_reference,
       coalesce(payment_date, created_at::date),
       coalesce(payment_notes, 'Carried over from earlier records')
from bookings
where amount_paid > 0
  and not exists (select 1 from booking_payments p where p.booking_id = bookings.id);

create or replace function sync_booking_amount_paid() returns trigger
language plpgsql as $$
declare
  target uuid := coalesce(new.booking_id, old.booking_id);
begin
  update bookings
     set amount_paid = coalesce((select sum(amount) from booking_payments where booking_id = target), 0)
   where id = target;
  return null;
end;
$$;

drop trigger if exists booking_payments_sync on booking_payments;
create trigger booking_payments_sync
  after insert or update or delete on booking_payments
  for each row execute function sync_booking_amount_paid();
