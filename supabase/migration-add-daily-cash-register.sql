-- Apply after migration-add-order-payments.sql and migration-add-expense-payment-details.sql.
begin;

create table if not exists public.daily_cash_sessions (
  shop_id uuid not null references public.shops(id) on delete cascade,
  cash_date date not null,
  opening_cents bigint not null check (opening_cents between 0 and 9007199254740991),
  opened_at timestamptz not null default now(),
  opened_by uuid references auth.users(id) on delete set null,
  counted_cents bigint check (counted_cents between 0 and 9007199254740991),
  cash_received_cents bigint,
  cash_spent_cents bigint,
  unclassified_count bigint check (unclassified_count >= 0),
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  primary key (shop_id, cash_date),
  check (
    (closed_at is null and closed_by is null and counted_cents is null
      and cash_received_cents is null and cash_spent_cents is null and unclassified_count is null)
    or
    (closed_at is not null and counted_cents is not null
      and cash_received_cents is not null and cash_spent_cents is not null and unclassified_count is not null)
  )
);

alter table public.daily_cash_sessions enable row level security;
drop policy if exists "Daily cash: shop members select" on public.daily_cash_sessions;
create policy "Daily cash: shop members select" on public.daily_cash_sessions
  for select to authenticated using (shop_id in (select public.user_shop_ids()));

revoke all on public.daily_cash_sessions from public, anon, authenticated;
grant select on public.daily_cash_sessions to authenticated;

create or replace function public.save_daily_cash_opening(p_shop_id uuid, p_cash_date date, p_opening_cents bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved jsonb;
begin
  perform public.check_order_payment_access(p_shop_id, false);
  if p_cash_date is null or p_cash_date < date '0001-01-01' or p_cash_date > (now() at time zone 'America/Bogota')::date then
    raise exception 'Selecciona una fecha de caja válida.';
  end if;
  if p_opening_cents is null or p_opening_cents not between 0 and 9007199254740991 then
    raise exception 'Ingresa un efectivo de apertura válido.';
  end if;

  insert into public.daily_cash_sessions as cash (shop_id, cash_date, opening_cents, opened_by)
  values (p_shop_id, p_cash_date, p_opening_cents, auth.uid())
  on conflict (shop_id, cash_date) do update set opening_cents = excluded.opening_cents
  where cash.closed_at is null
  returning to_jsonb(cash) into saved;

  if saved is null then
    raise exception 'La caja de esta fecha ya está cerrada.';
  end if;
  return saved;
end;
$$;

create or replace function public.close_daily_cash(
  p_shop_id uuid, p_cash_date date, p_opening_cents bigint, p_counted_cents bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cash_record public.daily_cash_sessions;
  start_at timestamptz;
  end_at timestamptz;
begin
  perform public.check_order_payment_access(p_shop_id, false);
  if p_counted_cents is null or p_counted_cents not between 0 and 9007199254740991 then
    raise exception 'Ingresa un conteo de efectivo válido.';
  end if;

  select * into cash_record from public.daily_cash_sessions
  where shop_id = p_shop_id and cash_date = p_cash_date for update;
  if not found then
    raise exception 'Guarda el efectivo de apertura antes de cerrar la caja.';
  end if;
  if cash_record.closed_at is not null then
    if cash_record.counted_cents = p_counted_cents and cash_record.opening_cents = p_opening_cents then
      return to_jsonb(cash_record);
    end if;
    raise exception 'La caja de esta fecha ya está cerrada.';
  end if;
  if cash_record.opening_cents is distinct from p_opening_cents then
    raise exception 'La apertura cambió. Revisa el monto actualizado antes de cerrar.';
  end if;

  start_at := p_cash_date::timestamp at time zone 'America/Bogota';
  end_at := (p_cash_date + 1)::timestamp at time zone 'America/Bogota';
  with movements as (
    select payment_method, amount_cents, false as is_expense from public.order_payments
    where shop_id = p_shop_id and payment_date = p_cash_date
    union all
    select payment_method, total_cents, false from public.sales
    where shop_id = p_shop_id and created_at >= start_at and created_at < end_at
    union all
    select payment_method, amount_cents, true from public.expenses
    where shop_id = p_shop_id and expense_date = p_cash_date and deleted_at is null
  ), totals as (
    select coalesce(sum(amount_cents) filter (where payment_method = 'efectivo' and not is_expense), 0) as received,
      coalesce(sum(amount_cents) filter (where payment_method = 'efectivo' and is_expense), 0) as spent,
      count(*) filter (where payment_method is null) as unclassified
    from movements
  )
  update public.daily_cash_sessions as cash set
    counted_cents = p_counted_cents,
    cash_received_cents = totals.received,
    cash_spent_cents = totals.spent,
    unclassified_count = totals.unclassified,
    closed_at = now(),
    closed_by = auth.uid()
  from totals where cash.shop_id = p_shop_id and cash.cash_date = p_cash_date
  returning cash.* into cash_record;
  return to_jsonb(cash_record);
end;
$$;

revoke all on function public.save_daily_cash_opening(uuid, date, bigint) from public, anon, authenticated;
revoke all on function public.close_daily_cash(uuid, date, bigint, bigint) from public, anon, authenticated;
grant execute on function public.save_daily_cash_opening(uuid, date, bigint) to authenticated;
grant execute on function public.close_daily_cash(uuid, date, bigint, bigint) to authenticated;

commit;
