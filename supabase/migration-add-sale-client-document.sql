-- Cédula del cliente guardada con la venta (se escribe al generar el recibo)
alter table public.sales
  add column if not exists client_document text;

create or replace function public.set_sale_client_document(p_sale_id uuid, p_document text)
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
    set client_document = nullif(left(trim(coalesce(p_document, '')), 20), '')
    where id = p_sale_id;
end;
$$;

revoke execute on function public.set_sale_client_document(uuid, text) from public, anon;
grant execute on function public.set_sale_client_document(uuid, text) to authenticated;
