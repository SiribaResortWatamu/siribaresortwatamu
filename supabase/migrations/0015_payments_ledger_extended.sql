-- The payment ledger now holds every payment received, not only those against
-- a direct booking:
--
--   entry_type 'booking'  a payment against one of our bookings (as before)
--   entry_type 'channel'  money received for an Airbnb / Booking.com stay that
--                         came in through the iCal sync. The feed carries no
--                         guest or price, so staff type them in here.
--   entry_type 'other'    standalone income (walk-in cash, safari, transfer...)
--
-- Channel payments are tied to the stay by the channel's own event id, not by
-- blocked_dates.id: the sync deletes and re-creates rows when dates change,
-- which would orphan a foreign key. A snapshot of the stay (apartment, dates,
-- guest label) is stored too, so a record survives the channel removing the
-- reservation.
alter table booking_payments alter column booking_id drop not null;

alter table booking_payments
  add column if not exists entry_type text not null default 'booking',
  add column if not exists currency text,
  add column if not exists label text,
  add column if not exists category text,
  add column if not exists gross_amount numeric(12,2),
  add column if not exists fee_amount numeric(12,2),
  add column if not exists channel_source text,
  add column if not exists channel_apartment_id uuid references apartments(id) on delete set null,
  add column if not exists channel_key text,
  add column if not exists apartment_name text,
  add column if not exists stay_start date,
  add column if not exists stay_end date;

-- Existing rows are all booking payments: take their currency from the booking.
update booking_payments p
   set currency = b.currency
  from bookings b
 where p.booking_id = b.id and p.currency is null;

alter table booking_payments drop constraint if exists booking_payments_kind_check;
alter table booking_payments add constraint booking_payments_kind_check
  check (kind in ('deposit','balance','full','payout','other'));

alter table booking_payments drop constraint if exists booking_payments_entry_type_check;
alter table booking_payments add constraint booking_payments_entry_type_check
  check (entry_type in ('booking','channel','other'));

alter table booking_payments drop constraint if exists booking_payments_target_check;
alter table booking_payments add constraint booking_payments_target_check
  check (entry_type <> 'booking' or booking_id is not null);

create index if not exists booking_payments_paid_on_idx on booking_payments (paid_on desc);
create index if not exists booking_payments_channel_idx
  on booking_payments (channel_source, channel_apartment_id, channel_key)
  where entry_type = 'channel';
