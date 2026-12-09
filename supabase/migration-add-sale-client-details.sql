-- Datos del recibo de venta editables: cliente (nombre, cédula, teléfono)
-- y garantía escrita a mano por cada producto.
alter table public.sales
  add column if not exists client_document text,
  add column if not exists client_phone text;

alter table public.sale_items
  add column if not exists warranty text;

drop function if exists public.set_sale_client_details(uuid, text, text, text);

create or replace function public.set_sale_client_details(
  p_sale_id uuid,
  p_name text,
  p_document text,
  p_phone text,
  p_warranties jsonb default '[]'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop_id uuid;
  v_item jsonb;
begin
  select shop_id into v_shop_id from public.sales where id = p_sale_id;
  if v_shop_id is null then
    raise exception 'Venta no encontrada.';
  end if;
  if v_shop_id not in (select public.user_shop_ids()) then
    raise exception 'No tienes acceso a esta venta.';
  end if;

  update public.sales
    set client_name = nullif(left(trim(coalesce(p_name, '')), 120), ''),
        client_document = nullif(left(trim(coalesce(p_document, '')), 20), ''),
        client_phone = nullif(left(trim(coalesce(p_phone, '')), 30), '')
    where id = p_sale_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_warranties, '[]'::jsonb))
  loop
    update public.sale_items
      set warranty = nullif(left(trim(coalesce(v_item ->> 'warranty', '')), 60), '')
      where id = (v_item ->> 'id')::uuid and sale_id = p_sale_id;
  end loop;
end;
$$;

revoke execute on function public.set_sale_client_details(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.set_sale_client_details(uuid, text, text, text, jsonb) to authenticated;
