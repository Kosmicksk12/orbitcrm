-- Colores disponibles por producto (texto libre, separado por comas)
alter table public.inventory_products
  add column if not exists colors text;
