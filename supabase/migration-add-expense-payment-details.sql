alter table public.expenses
  add column if not exists spent_by text
    constraint expenses_spent_by_check
    check (char_length(spent_by) <= 120 and spent_by ~ '[^[:space:]]'),
  add column if not exists payment_method text
    constraint expenses_payment_method_check
    check (payment_method in ('efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'otro'));
