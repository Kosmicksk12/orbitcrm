import { OrdersBoard } from "@/components/orders/OrdersBoard";

export const metadata = { title: "Órdenes de servicio" };

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ orden?: string | string[]; nueva?: string | string[]; saldo?: string | string[] }>;
}) {
  const { orden, nueva, saldo } = await searchParams;
  const initialOrderId = typeof orden === "string" ? orden : "";
  const startNewOrder = nueva === "1";
  const startWithPendingBalance = saldo === "pendiente";

  return (
    <OrdersBoard
      key={JSON.stringify([initialOrderId, startNewOrder, startWithPendingBalance])}
      initialOrderId={initialOrderId}
      startNewOrder={startNewOrder}
      startWithPendingBalance={startWithPendingBalance}
    />
  );
}
