-- A combined invoice or receipt for linked stays shows what has been paid and
-- what is still owed across the whole visit. That picture is frozen onto the
-- document when it is created, like the line items, so an issued document
-- never changes after the fact.
alter table documents add column if not exists account_summary jsonb;
