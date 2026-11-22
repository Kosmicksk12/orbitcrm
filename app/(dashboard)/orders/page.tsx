import { OrdersBoard } from "@/components/orders/OrdersBoard";

export const metadata = { title: "Órdenes de servicio" };

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ orden?: string | string[]; nueva?: string | string[] }>;
}) {
  const { orden, nueva } = await searchParams;
  const initialOrderId = typeof orden === "string" ? orden : "";
  const startNewOrder = nueva === "1";

  return (
    <OrdersBoard
      key={JSON.stringify([initialOrderId, startNewOrder])}
      initialOrderId={initialOrderId}
      startNewOrder={startNewOrder}
    />
  );
}
