create table if not exists branches (
  id serial primary key,
  code text not null unique,
  name text not null,
  address text not null,
  phone text not null,
  email text not null,
  opening_hours text not null default '',
  active boolean not null default true,
  manager_id int,
  created_at timestamptz not null default now()
);

create table if not exists branch_roles (
  key text primary key,
  name text not null,
  head_office boolean not null
);
create table if not exists branch_permissions (key text primary key, description text not null);
create table if not exists role_permissions (
  role text not null references branch_roles(key),
  permission text not null references branch_permissions(key),
  primary key (role, permission)
);

create table if not exists branch_users (
  id serial primary key,
  email text not null unique check (email = lower(email)),
  name text not null,
  password_hash text not null,
  role text not null references branch_roles(key),
  branch_id int references branches(id),
  active boolean not null default true,
  failed_logins int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  check ((role in ('SUPER_ADMIN','HO_ADMIN')) = (branch_id is null))
);
do $$ begin
  alter table branches add constraint branches_manager_fk foreign key (manager_id) references branch_users(id);
exception when duplicate_object then null; end $$;

create table if not exists sessions (
  token_hash text primary key,
  user_id int not null references branch_users(id),
  expires_at timestamptz not null
);

create table if not exists currencies (
  code char(3) primary key,
  name text not null,
  decimals int not null default 2
);
-- rates are foreign units per 1 GBP
create table if not exists exchange_rates (
  currency char(3) primary key references currencies(code),
  mid_rate numeric(18,8) not null check (mid_rate > 0),
  buy_margin_pct numeric(6,3) not null default 2.5 check (buy_margin_pct >= 0 and buy_margin_pct < 50),
  sell_margin_pct numeric(6,3) not null default 2.5 check (sell_margin_pct >= 0 and sell_margin_pct < 50),
  source text not null,
  updated_at timestamptz not null default now()
);
create table if not exists rate_sync_log (
  id serial primary key,
  ok boolean not null,
  detail text not null,
  at timestamptz not null default now()
);

create table if not exists customers (
  id serial primary key,
  name text not null,
  email text not null,
  phone text not null,
  created_at timestamptz not null default now()
);

create sequence if not exists request_ref_seq;
create sequence if not exists transaction_ref_seq;

create table if not exists customer_requests (
  id serial primary key,
  reference text not null unique,
  customer_id int not null references customers(id),
  branch_id int references branches(id),
  type text not null check (type in ('BUY','SELL')),
  currency char(3) not null references currencies(code),
  amount numeric(14,2) not null check (amount > 0),
  quoted_rate numeric(18,8) not null,
  notes text not null default '',
  priority text not null default 'NORMAL' check (priority in ('NORMAL','HIGH','URGENT')),
  status text not null check (status in ('NEW','PENDING_REVIEW','ACCEPTED','REJECTED','AWAITING_CONFIRMATION',
    'RESCHEDULED','CUSTOMER_CONFIRMED','CUSTOMER_ARRIVED','VERIFICATION','PROCESSING','AWAITING_PAYMENT',
    'AWAITING_HANDOVER','COMPLETED','CANCELLED','NO_SHOW')),
  assigned_staff_id int references branch_users(id),
  accepted_by int references branch_users(id),
  accepted_at timestamptz,
  confirm_token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists requests_branch_status on customer_requests(branch_id, status);
create index if not exists requests_created on customer_requests(created_at);

create table if not exists branch_request_assignments (
  id serial primary key,
  request_id int not null references customer_requests(id),
  from_branch_id int references branches(id),
  to_branch_id int not null references branches(id),
  assigned_by int references branch_users(id),
  reason text not null default '',
  at timestamptz not null default now()
);

create table if not exists request_status_history (
  id serial primary key,
  request_id int not null references customer_requests(id),
  previous_status text,
  new_status text not null,
  staff_id int references branch_users(id),
  branch_id int references branches(id),
  comment text not null default '',
  at timestamptz not null default now()
);
create index if not exists history_request on request_status_history(request_id);

create table if not exists customer_appointments (
  id serial primary key,
  request_id int not null references customer_requests(id),
  visit_at timestamp not null,          -- UK wall-clock time at the branch
  confirmed_by_customer_at timestamptz,
  current boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists one_current_appointment on customer_appointments(request_id) where current;

create table if not exists customer_visit_records (
  id serial primary key,
  request_id int not null unique references customer_requests(id),
  arrived_at timestamptz not null default now(),
  arrived_by int not null references branch_users(id),
  id_type text,
  id_last4 text,
  verified_at timestamptz,
  verified_by int references branch_users(id)
);

create table if not exists exchange_transactions (
  id serial primary key,
  reference text not null unique,
  request_id int not null references customer_requests(id),
  branch_id int not null references branches(id),
  type text not null check (type in ('BUY','SELL')),
  currency char(3) not null references currencies(code),
  requested_amount numeric(14,2) not null,
  foreign_amount numeric(14,2) not null,
  rate numeric(18,8) not null,
  mid_rate numeric(18,8) not null,
  fee_gbp numeric(14,2) not null default 0,
  gbp_amount numeric(14,2) not null,       -- GBP the customer pays (BUY) or receives (SELL), fee included
  margin_gbp numeric(14,2) not null,
  payment_method text not null check (payment_method in ('CASH','CARD','BANK_TRANSFER')),
  rate_change_confirmed boolean not null default false,
  internal_notes text not null default '',
  staff_id int not null references branch_users(id),
  state text not null default 'OPEN' check (state in ('OPEN','COMPLETED','VOID')),
  reverses_id int unique references exchange_transactions(id),
  reversal_reason text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  completed_by int references branch_users(id)
);
create unique index if not exists one_live_transaction on exchange_transactions(request_id)
  where state <> 'VOID' and reverses_id is null;
create index if not exists tx_branch_completed on exchange_transactions(branch_id, completed_at);

create table if not exists transaction_payments (
  id serial primary key,
  transaction_id int not null references exchange_transactions(id),
  direction text not null check (direction in ('IN','OUT')),
  currency char(3) not null,
  amount numeric(14,2) not null,
  method text not null check (method in ('CASH','CARD','BANK_TRANSFER')),
  external_ref text not null default '',
  evidence_note text not null default '',
  confirmed_by int not null references branch_users(id),
  confirmed_at timestamptz not null default now(),
  unique (transaction_id, direction)
);
create table if not exists cash_collection_records (
  id serial primary key,
  payment_id int not null unique references transaction_payments(id),
  branch_id int not null references branches(id),
  currency char(3) not null, amount numeric(14,2) not null,
  at timestamptz not null default now()
);
create table if not exists currency_handover_records (
  id serial primary key,
  payment_id int not null unique references transaction_payments(id),
  branch_id int not null references branches(id),
  currency char(3) not null, amount numeric(14,2) not null,
  at timestamptz not null default now()
);
create table if not exists branch_daily_cash_records (
  branch_id int not null references branches(id),
  day date not null,
  currency char(3) not null,
  received numeric(14,2) not null default 0,
  paid numeric(14,2) not null default 0,
  primary key (branch_id, day, currency)
);

create table if not exists system_notifications (
  id serial primary key,
  user_id int not null references branch_users(id),
  branch_id int references branches(id),
  request_id int references customer_requests(id),
  title text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notif_user on system_notifications(user_id, read_at);

create table if not exists email_templates (
  key text primary key,
  subject text not null,
  body text not null,
  enabled boolean not null default true
);
create table if not exists email_notifications (
  id serial primary key,
  template_key text not null references email_templates(key),
  request_id int references customer_requests(id),
  to_email text not null,
  subject text not null,
  body text not null,
  status text not null default 'QUEUED' check (status in ('QUEUED','SENDING','SENT','LOGGED','FAILED')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create table if not exists email_delivery_logs (
  id serial primary key,
  email_id int not null references email_notifications(id),
  ok boolean not null,
  detail text not null,
  at timestamptz not null default now()
);

create table if not exists staff_activity_logs (
  id serial primary key,
  user_id int references branch_users(id),
  branch_id int references branches(id),
  action text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create table if not exists transaction_audit_logs (
  id serial primary key,
  transaction_id int not null references exchange_transactions(id),
  user_id int not null references branch_users(id),
  action text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);

-- Records that must never be edited or removed
create or replace function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% records are append-only', tg_table_name; end $$;
do $$ declare t text; begin
  foreach t in array array['request_status_history','transaction_payments','cash_collection_records',
    'currency_handover_records','email_delivery_logs','staff_activity_logs','transaction_audit_logs',
    'branch_request_assignments'] loop
    execute format('drop trigger if exists append_only on %I', t);
    execute format('create trigger append_only before update or delete on %I for each row execute function forbid_change()', t);
  end loop;
end $$;

create or replace function guard_transaction() returns trigger language plpgsql as $$
declare legs int;
begin
  if tg_op = 'DELETE' then raise exception 'transactions cannot be deleted'; end if;
  if tg_op = 'UPDATE' and old.state <> 'OPEN' then raise exception 'finalised transactions cannot be changed'; end if;
  if new.state = 'COMPLETED' and new.reverses_id is null then
    select count(*) into legs from transaction_payments where transaction_id = new.id;
    if legs <> 2 then raise exception 'both money-in and money-out must be confirmed before completion'; end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_tx on exchange_transactions;
create trigger guard_tx before insert or update or delete on exchange_transactions
  for each row execute function guard_transaction();
