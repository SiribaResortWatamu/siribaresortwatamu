-- Staff can record a guest and a booking without an email address (walk-ins,
-- phone and WhatsApp bookings). The public forms still require one.
--
-- guests_email_key is a unique index on lower(email); several rows with a null
-- email do not conflict with each other, so it needs no change.
alter table guests   alter column email drop not null;
alter table bookings alter column guest_email_snapshot drop not null;
