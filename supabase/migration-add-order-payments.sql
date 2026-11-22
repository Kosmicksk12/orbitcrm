-- Apply after the subscription, payment-method and soft-delete migrations.
-- Existing paid_cents stay in place. A historical balance acquires no date.
begin;

alter table public.service_orders add column if not exists legacy_paid_cents bigint;
alter table public.service_orders add column if not exists legacy_payment_method text;

create table if not exists public.order_payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  order_id uuid references public.service_orders(id) on delete set null,
  order_number text not null,
  recorded_by uuid references auth.users(id) on delete set null,
  payment_date date not null,
  payment_method text not null check (payment_method in ('efectivo', 'nequi', 'daviplata', 'bold')),
  amount_cents bigint not null,
  reverses_id uuid unique references public.order_payments(id),
  created_at timestamptz not null default now(),
  check ((reverses_id is null and amount_cents > 0) or (reverses_id is not null and amount_cents < 0))
);

create index if not exists order_payments_shop_date_idx on public.order_payments(shop_id, payment_date, id);
create index if not exists order_payments_order_idx on public.order_payments(order_id, payment_date, id);

alter table public.order_payments enable row level security;
drop policy if exists "Order payments: shop members select" on public.order_payments;
create policy "Order payments: shop members select" on public.order_payments
  for select to authenticated using (shop_id in (select public.user_shop_ids()));

revoke all on public.order_payments from public, anon, authenticated;
grant select on public.order_payments to authenticated;

create or replace function public.check_order_payment_access(p_shop_id uuid, p_admin boolean)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.shop_members as member
    where member.shop_id = p_shop_id and member.user_id = auth.uid()
      and (not p_admin or member.role = 'admin')
  ) then
    raise exception 'No tienes permiso para registrar este movimiento.';
  end if;
  if not exists (
    select 1 from public.shops as shop
    where shop.id = p_shop_id and (
      shop.subscription_status = 'active' or
      (shop.subscription_status = 'trialing' and shop.trial_ends_at > now())
    )
  ) then
    raise exception 'El taller está en modo de solo lectura.';
  end if;
end;
$$;

revoke all on function public.check_order_payment_access(uuid, boolean) from public, anon, authenticated;

-- Old clients can still send historical balances on orders without a ledger.
-- Once the first dated payment exists, only the functions can change the total paid.
create or replace function public.guard_order_payment_totals()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.legacy_paid_cents is not null or new.legacy_payment_method is not null then
        raise exception 'Registra los pagos desde Abonos.';
      end if;
    elsif new.legacy_paid_cents is distinct from old.legacy_paid_cents
      or new.legacy_payment_method is distinct from old.legacy_payment_method
      or (old.legacy_paid_cents is not null and new.payment_method is distinct from old.payment_method)
      or (old.legacy_paid_cents is not null and new.paid_cents is distinct from old.paid_cents) then
      raise exception 'Registra los pagos desde Abonos.';
    end if;
  end if;

  if new.status = 'pagada' and new.paid_cents < new.total_cents then
    -- Allow non-financial edits to inconsistent historical rows.
    if tg_op = 'INSERT' then
      raise exception 'Registra el saldo completo para marcar la orden como pagada.';
    elsif (new.status, new.total_cents, new.paid_cents)
      is distinct from (old.status, old.total_cents, old.paid_cents) then
      raise exception 'Registra el saldo completo para marcar la orden como pagada.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_order_payment_totals on public.service_orders;
create trigger guard_order_payment_totals
  before insert or update on public.service_orders for each row
  execute function public.guard_order_payment_totals();

create or replace function public.record_order_payment(
  p_order_id uuid, p_amount_cents bigint, p_payment_method text, p_payment_date date, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.service_orders;
  v_existing public.order_payments;
begin
  if p_request_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Ingresa un monto mayor que cero.';
  end if;
  if p_payment_method is null or p_payment_method not in ('efectivo', 'nequi', 'daviplata', 'bold') then
    raise exception 'Selecciona el método de pago.';
  end if;
  if p_payment_date is null or p_payment_date < date '0001-01-01'
    or p_payment_date > (now() at time zone 'America/Bogota')::date then
    raise exception 'Elige una fecha de pago válida que no sea futura.';
  end if;

  -- Lock the order before checking the balance or any prior attempt.
  select * into v_order from public.service_orders as service_order
  where service_order.id = p_order_id
    and service_order.deleted_at is null
    and exists (
      select 1 from public.shop_members as member
      where member.shop_id = service_order.shop_id and member.user_id = auth.uid()
    )
  for update;
  if not found then raise exception 'No encontramos la orden.'; end if;
  perform public.check_order_payment_access(v_order.shop_id, false);

  select * into v_existing from public.order_payments where id = p_request_id;
  if found then
    if v_existing.order_id = p_order_id and v_existing.reverses_id is null
      and v_existing.amount_cents = p_amount_cents and v_existing.payment_method = p_payment_method
      and v_existing.payment_date = p_payment_date then
      return to_jsonb(v_order);
    end if;
    raise exception 'Ese identificador de pago ya está en uso.';
  end if;

  if p_amount_cents > v_order.total_cents::numeric - v_order.paid_cents then
    raise exception 'El monto excede el saldo pendiente. Actualiza la orden y vuelve a intentar.';
  end if;

  insert into public.order_payments
    (id, shop_id, order_id, order_number, recorded_by, payment_date, payment_method, amount_cents)
  values (p_request_id, v_order.shop_id, v_order.id, v_order.order_number, auth.uid(),
    p_payment_date, p_payment_method, p_amount_cents);

  update public.service_orders
  set legacy_paid_cents = coalesce(v_order.legacy_paid_cents, v_order.paid_cents),
      legacy_payment_method = case when v_order.legacy_paid_cents is null
        then v_order.payment_method else v_order.legacy_payment_method end,
      paid_cents = v_order.paid_cents + p_amount_cents,
      payment_method = p_payment_method
  where id = v_order.id returning * into v_order;
  return to_jsonb(v_order);
end;
$$;

create or replace function public.create_order_with_payment(
  p_shop_id uuid, p_order jsonb, p_amount_cents bigint, p_payment_method text, p_payment_date date, p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_status text := coalesce(p_order->>'status', 'recibido');
begin
  perform public.check_order_payment_access(p_shop_id, false);
  if p_request_id is null then raise exception 'Falta el identificador de la operación.'; end if;
  if nullif(trim(p_order->>'client_name'), '') is null or nullif(trim(p_order->>'client_phone'), '') is null then
    raise exception 'Completa el nombre y teléfono del cliente.';
  end if;
  if v_status not in ('recibido', 'diagnostico', 'en_reparacion', 'listo', 'entregado', 'pagada') then
    raise exception 'El estado de la orden no es válido.';
  end if;

  -- Serialize retries of the same intake before creating another order.
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select payment.order_id into v_order_id
  from public.order_payments as payment
  where payment.id = p_request_id and payment.shop_id = p_shop_id
    and payment.recorded_by = auth.uid() and payment.reverses_id is null;
  if v_order_id is not null then
    perform public.record_order_payment(v_order_id, p_amount_cents, p_payment_method, p_payment_date, p_request_id);
    return v_order_id;
  end if;
  if exists (select 1 from public.order_payments where id = p_request_id) then
    raise exception 'Ese identificador de pago ya está en uso.';
  end if;

  insert into public.service_orders (
    owner_id, shop_id, client_name, client_phone, device_brand, device_model,
    problem_description, technician, status, total_cents, cost_cents, warranty_days, notes
  ) values (
    auth.uid(), p_shop_id, trim(p_order->>'client_name'), trim(p_order->>'client_phone'),
    p_order->>'device_brand', p_order->>'device_model', p_order->>'problem_description',
    p_order->>'technician', case when v_status = 'pagada' then 'recibido' else v_status end,
    coalesce((p_order->>'total_cents')::bigint, 0), coalesce((p_order->>'cost_cents')::bigint, 0),
    coalesce((p_order->>'warranty_days')::integer, 90), p_order->>'notes'
  ) returning id into v_order_id;

  perform public.record_order_payment(v_order_id, p_amount_cents, p_payment_method, p_payment_date, p_request_id);
  if v_status = 'pagada' then
    update public.service_orders set status = v_status where id = v_order_id;
  end if;
  return v_order_id;
end;
$$;

create or replace function public.reverse_order_payment(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.service_orders;
  v_payment public.order_payments;
  v_method text;
begin
  select * into v_payment from public.order_payments as payment
  where payment.id = p_payment_id and payment.reverses_id is null
    and exists (
      select 1 from public.shop_members as member
      where member.shop_id = payment.shop_id and member.user_id = auth.uid() and member.role = 'admin'
    );
  if not found then raise exception 'No encontramos un abono que puedas reversar.'; end if;
  perform public.check_order_payment_access(v_payment.shop_id, true);

  select * into v_order from public.service_orders
  where id = v_payment.order_id and shop_id = v_payment.shop_id and deleted_at is null for update;
  if not found then raise exception 'Restáura la orden antes de reversar el abono.'; end if;
  if exists (select 1 from public.order_payments where reverses_id = v_payment.id) then return to_jsonb(v_order); end if;
  if v_order.status = 'pagada' and v_order.paid_cents - v_payment.amount_cents < v_order.total_cents then
    raise exception 'Cambia el estado Pagada antes de reversar un abono que dejará saldo pendiente.';
  end if;

  insert into public.order_payments
    (shop_id, order_id, order_number, recorded_by, payment_date, payment_method, amount_cents, reverses_id)
  values (v_order.shop_id, v_order.id, v_order.order_number, auth.uid(),
    (now() at time zone 'America/Bogota')::date, v_payment.payment_method, -v_payment.amount_cents, v_payment.id);

  select payment.payment_method into v_method
  from public.order_payments as payment
  where payment.order_id = v_order.id and payment.amount_cents > 0
    and not exists (select 1 from public.order_payments where reverses_id = payment.id)
  order by payment.created_at desc, payment.id desc limit 1;

  update public.service_orders
  set paid_cents = v_order.paid_cents - v_payment.amount_cents,
      payment_method = coalesce(v_method, v_order.legacy_payment_method)
  where id = v_order.id returning * into v_order;
  return to_jsonb(v_order);
end;
$$;

revoke all on function public.record_order_payment(uuid, bigint, text, date, uuid) from public, anon, authenticated;
revoke all on function public.create_order_with_payment(uuid, jsonb, bigint, text, date, uuid) from public, anon, authenticated;
revoke all on function public.reverse_order_payment(uuid) from public, anon, authenticated;
grant execute on function public.record_order_payment(uuid, bigint, text, date, uuid) to authenticated;
grant execute on function public.create_order_with_payment(uuid, jsonb, bigint, text, date, uuid) to authenticated;
grant execute on function public.reverse_order_payment(uuid) to authenticated;

commit;
