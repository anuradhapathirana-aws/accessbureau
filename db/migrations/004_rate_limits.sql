-- Short-lived counters that limit sign-in attempts, orders and messages (src/lib/limits.ts). The worker deletes expired rows.
-- They replace branch_users.failed_logins and locked_until, which are no longer used.
create table if not exists rate_limits (
  key text primary key,
  hits int not null,
  resets_at timestamptz not null
);
create index if not exists rate_limits_resets_at on rate_limits(resets_at);
