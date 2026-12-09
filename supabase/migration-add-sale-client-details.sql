-- Datos del cliente editables desde el recibo de venta (nombre, cédula, teléfono)
alter table public.sales
  add column if not exists client_document text,
  add column if not exists client_phone text;

create or replace function public.set_sale_client_details(
  p_sale_id uuid,
  p_name text,
  p_document text,
  p_phone text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop_id uuid;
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
end;
$$;

revoke execute on function public.set_sale_client_details(uuid, text, text, text) from public, anon;
grant execute on function public.set_sale_client_details(uuid, text, text, text) to authenticated;
