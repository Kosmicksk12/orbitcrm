export type OrderStatus =
  | "recibido"
  | "diagnostico"
  | "en_reparacion"
  | "listo"
  | "entregado"
  | "pagada";

export type ShopRole = "admin" | "member";

export type PaymentMethod = "efectivo" | "nequi" | "daviplata" | "bold";

export const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: "efectivo", label: "Efectivo" },
  { id: "nequi", label: "Nequi" },
  { id: "daviplata", label: "Daviplata" },
  { id: "bold", label: "Bold" },
];

export interface ShopMember {
  shop_id: string;
  user_id: string;
  role: ShopRole;
  created_at: string;
  email?: string;
  full_name?: string | null;
}

export interface ShopInvite {
  id: string;
  shop_id: string;
  email: string;
  role: ShopRole;
  invited_by: string | null;
  created_at: string;
}

export interface ServiceOrder {
  id: string;
  owner_id: string;
  shop_id: string;
  order_number: string;
  client_name: string;
  client_phone: string;
  device_brand: string | null;
  device_model: string | null;
  problem_description: string | null;
  technician: string | null;
  status: OrderStatus;
  total_cents: number;
  paid_cents: number;
  legacy_paid_cents?: number | null;
  legacy_payment_method?: PaymentMethod | null;
  cost_cents: number;
  payment_method: PaymentMethod | null;
  warranty_days: number;
  notes: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderPayment {
  id: string;
  order_id: string | null;
  order_number: string;
  payment_date: string;
  payment_method: PaymentMethod;
  amount_cents: number;
  reverses_id: string | null;
  created_at: string;
}

/** A client is not its own table — it's every service_orders row for a given
 * phone number, rolled up. This mirrors how the shop actually thinks about
 * clients: their whole history is just "everything we've ever repaired for
 * them". */
export interface ClientSummary {
  client_name: string;
  client_phone: string;
  total_spent_cents: number;
  balance_cents: number;
  repairs_count: number;
  active_warranties_count: number;
  devices: string[];
  last_visit: string;
  orders: ServiceOrder[];
}

export interface InventoryProduct {
  id: string;
  owner_id: string;
  shop_id: string;
  name: string;
  brand: string | null;
  category: string;
  detail: string | null;
  colors: string | null;
  sale_price_cents: number;
  cost_price_cents: number;
  stock_qty: number;
  low_stock_threshold: number;
  created_at: string;
  updated_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  product_name: string;
  unit_price_cents: number;
  unit_cost_cents: number;
  quantity: number;
  subtotal_cents: number;
  warranty?: string | null;
}

export interface Sale {
  id: string;
  owner_id: string;
  shop_id: string;
  client_name: string | null;
  client_document?: string | null;
  client_phone?: string | null;
  total_cents: number;
  payment_method: PaymentMethod | null;
  created_at: string;
  sale_items?: SaleItem[];
}

export const EXPENSE_PAYMENT_METHODS = [
  { id: "efectivo", label: "Efectivo" },
  { id: "nequi", label: "Nequi" },
  { id: "daviplata", label: "Daviplata" },
  { id: "transferencia", label: "Transferencia bancaria" },
  { id: "tarjeta", label: "Tarjeta" },
  { id: "otro", label: "Otro" },
] as const;

export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number]["id"];

export interface Expense {
  id: string;
  owner_id: string;
  shop_id: string;
  category: string;
  description: string;
  amount_cents: number;
  expense_date: string;
  spent_by: string | null;
  payment_method: ExpensePaymentMethod | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderPhoto {
  id: string;
  owner_id: string;
  shop_id: string;
  order_id: string;
  storage_path: string;
  created_at: string;
}

export interface WhatsAppMessage {
  id: string;
  owner_id: string;
  shop_id: string;
  order_id: string | null;
  order_number: string | null;
  client_name: string;
  client_phone: string;
  message: string;
  context: "orden" | "garantia" | "manual";
  created_at: string;
}

export type RequestedProductStatus = "pendiente" | "comprado";

export interface RequestedProduct {
  id: string;
  owner_id: string;
  shop_id: string;
  product_name: string;
  client_name: string | null;
  notes: string | null;
  status: RequestedProductStatus;
  created_at: string;
  updated_at: string;
}

export const EXPENSE_CATEGORIES = [
  "Repuestos",
  "Insumos",
  "Arriendo",
  "Servicios",
  "Transporte",
  "Nómina",
  "Otro",
];

export const ORDER_STATUSES: { id: OrderStatus; label: string }[] = [
  { id: "recibido", label: "Recibido" },
  { id: "diagnostico", label: "Diagnóstico" },
  { id: "en_reparacion", label: "En reparación" },
  { id: "listo", label: "Listo" },
  { id: "entregado", label: "Entregado" },
  { id: "pagada", label: "Pagada" },
];
