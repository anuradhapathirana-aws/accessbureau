-- Rate guarantee, quoted total and preparation progress for online orders.
alter table customer_requests add column if not exists quoted_gbp numeric(14,2);
alter table customer_requests add column if not exists rate_expires_at timestamptz;  -- null = rate not guaranteed
alter table customer_requests add column if not exists prep text not null default 'NONE' check (prep in ('NONE','PREPARING','READY'));

insert into settings values ('rate_lock_hours','48'),('min_order_gbp','250') on conflict do nothing;

-- Databases created before this migration keep their own edited templates; only add what is missing.
update email_templates set body = replace(replace(body,
    'Next steps:', E'Rate: {{rate}}\nTotal: {{total}}\nTrack your order: {{link}}\n\nNext steps:'),
    'The exchange rate is confirmed at the branch.', '{{rate_note}}')
  where key = 'request_received' and position('{{link}}' in body) = 0;
