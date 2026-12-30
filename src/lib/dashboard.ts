import { one, rows } from "./db";
import { User, require_, can } from "./auth";

/** Every figure is computed live and filtered by the user's branch (null = all branches). */
export async function dashboard(user: User) {
  require_(user, "request.view");
  const b = [user.branch_id];
  const counts = await one(
    `select count(*) filter (where r.created_at::date = current_date)::int "Today's requests",
      count(*) filter (where status='NEW')::int "New",
      count(*) filter (where status in ('PENDING_REVIEW','AWAITING_CONFIRMATION') or (status='RESCHEDULED' and accepted_at is null))::int "Pending",
      count(*) filter (where status in ('ACCEPTED','CUSTOMER_CONFIRMED') or (status='RESCHEDULED' and accepted_at is not null))::int "Accepted",
      count(*) filter (where accepted_at is not null and status in ('ACCEPTED','CUSTOMER_CONFIRMED','RESCHEDULED') and a.visit_at::date=current_date)::int "Expected today",
      count(*) filter (where status in ('CUSTOMER_ARRIVED','VERIFICATION','PROCESSING','AWAITING_PAYMENT','AWAITING_HANDOVER'))::int "Being served",
      count(*) filter (where status='COMPLETED')::int "Completed",
      count(*) filter (where status='CANCELLED')::int "Cancelled",
      count(*) filter (where status='NO_SHOW')::int "No-shows",
      count(*)::int "All requests"
     from customer_requests r left join customer_appointments a on a.request_id=r.id and a.current
     where ($1::int is null or r.branch_id=$1)`, b);
  const showMoney = can(user, "reports.view");
  const today = showMoney ? await one(
    `select
      coalesce(sum(p.amount) filter (where p.currency='GBP' and p.direction='IN'),0)::numeric(14,2) "GBP received",
      coalesce(sum(p.amount) filter (where p.currency='GBP' and p.direction='OUT'),0)::numeric(14,2) "GBP paid"
     from transaction_payments p join exchange_transactions t on t.id=p.transaction_id
     where p.confirmed_at::date=current_date and ($1::int is null or t.branch_id=$1)`, b) : null;
  const sales = showMoney ? await one(
    `select count(*) filter (where type='BUY' and reverses_id is null and not exists (select 1 from exchange_transactions x where x.reverses_id=t.id))::int "Buy transactions",
      count(*) filter (where type='SELL' and reverses_id is null and not exists (select 1 from exchange_transactions x where x.reverses_id=t.id))::int "Sell transactions",
      coalesce(sum(gbp_amount),0)::numeric(14,2) "Completed value (GBP)",
      coalesce(sum(margin_gbp),0)::numeric(14,2) "Estimated gross margin (GBP)"
     from exchange_transactions t where state='COMPLETED' and completed_at::date=current_date and ($1::int is null or branch_id=$1)`, b) : null;
  const currencies = showMoney ? await rows(
    `select p.currency,
      coalesce(sum(p.amount) filter (where direction='IN'),0)::numeric(14,2) received,
      coalesce(sum(p.amount) filter (where direction='OUT'),0)::numeric(14,2) issued
     from transaction_payments p join exchange_transactions t on t.id=p.transaction_id
     where p.currency<>'GBP' and p.confirmed_at::date=current_date and ($1::int is null or t.branch_id=$1)
     group by 1 order by 1`, b) : [];
  const branches = user.branch_id === null ? await rows(
    `select b.code, b.name, b.active,
      (select count(*)::int from customer_requests r where r.branch_id=b.id) requests,
      (select count(*)::int from customer_requests r where r.branch_id=b.id and r.status='COMPLETED') completed,
      (select coalesce(sum(gbp_amount),0)::numeric(14,2) from exchange_transactions t where t.branch_id=b.id and state='COMPLETED') value,
      (select coalesce(sum(margin_gbp),0)::numeric(14,2) from exchange_transactions t where t.branch_id=b.id and state='COMPLETED') margin
     from branches b order by b.code`) : [];
  return { counts, today: today && { ...today, ...sales }, currencies, branches };
}
