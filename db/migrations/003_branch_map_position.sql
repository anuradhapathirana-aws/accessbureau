-- Where each branch is shown on the Contact page map, as in the old system. Both or neither.
alter table branches add column if not exists latitude numeric(9,6) check (latitude between -90 and 90);
alter table branches add column if not exists longitude numeric(9,6) check (longitude between -180 and 180);
alter table branches add constraint branches_position check ((latitude is null) = (longitude is null));
