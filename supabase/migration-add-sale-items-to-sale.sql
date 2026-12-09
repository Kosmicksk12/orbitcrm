-- Agregar productos a una venta ya registrada (descuenta stock de inventario
-- y recalcula el total de la venta).
create or replace function public.add_sale_items(p_sale_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop_id uuid;
  v_item jsonb;
  v_product record;
  v_product_id uuid;
  v_qty integer;
  v_name text;
  v_price bigint;
  v_cost bigint;
begin
  select shop_id into v_shop_id from public.sales where id = p_sale_id;
  if v_shop_id is null then
    raise exception 'Venta no encontrada.';
  end if;
  if v_shop_id not in (select public.user_shop_ids()) then
    raise exception 'No tienes acceso a esta venta.';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay productos para agregar.';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := nullif(v_item ->> 'product_id', '')::uuid;
    v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
    if v_qty < 1 then
      raise exception 'La cantidad debe ser al menos 1.';
    end if;

    if v_product_id is not null then
      select * into v_product from public.inventory_products
        where id = v_product_id and shop_id = v_shop_id
        for update;
      if v_product is null then
        raise exception 'Uno de los productos no existe o no pertenece a tu taller.';
      end if;
      if v_product.stock_qty < v_qty then
        raise exception 'Stock insuficiente de "%": quedan % y pediste %.', v_product.name, v_product.stock_qty, v_qty;
      end if;
      v_name := v_product.name;
      v_price := v_product.sale_price_cents;
      v_cost := v_product.cost_price_cents;
      update public.inventory_products set stock_qty = stock_qty - v_qty where id = v_product.id;
    else
      v_name := coalesce(nullif(trim(v_item ->> 'custom_name'), ''), 'Ítem sin nombre');
      v_price := coalesce((v_item ->> 'custom_price_cents')::bigint, 0);
      v_cost := coalesce((v_item ->> 'custom_cost_cents')::bigint, 0);
    end if;

    insert into public.sale_items
      (sale_id, product_id, product_name, unit_price_cents, unit_cost_cents, quantity, subtotal_cents)
    values
      (p_sale_id, v_product_id, v_name, v_price, v_cost, v_qty, v_price * v_qty);
  end loop;

  update public.sales
    set total_cents = (select coalesce(sum(subtotal_cents), 0) from public.sale_items where sale_id = p_sale_id)
    where id = p_sale_id;
end;
$$;

revoke execute on function public.add_sale_items(uuid, jsonb) from public, anon;
grant execute on function public.add_sale_items(uuid, jsonb) to authenticated;
