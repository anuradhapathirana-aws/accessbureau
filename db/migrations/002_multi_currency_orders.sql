-- An order can hold several currencies. Each is its own row, so the money code is unchanged; lead_id joins them.
alter table customer_requests add column if not exists lead_id int references customer_requests(id);
update customer_requests set lead_id = id where lead_id is null;
alter table customer_requests alter column lead_id set not null;
create index if not exists requests_lead on customer_requests(lead_id);

-- Buy: the rate is held while the order is prepared, then for this many hours once it is ready. Null for Sell.
alter table customer_requests add column if not exists rate_ready_hours int;
insert into settings values ('buy_lock_ready_hours','24'),('buy_lock_max_hours','72'),('sell_lock_hours','48') on conflict do nothing;
delete from settings where key = 'rate_lock_hours';

-- Which currencies the website offers, and in what order.
alter table currencies add column if not exists web_visible boolean not null default true;
alter table currencies add column if not exists position int;
update currencies set position = x.p from (values ('EUR',1),('USD',2),('AUD',3),('BBD',4),('BRL',5),('CAD',6)) x(c,p) where code = x.c and position is null;
