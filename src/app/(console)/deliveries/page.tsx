import type { Metadata } from "next";
import OrdersList from "@/components/OrdersList";

export const metadata: Metadata = { title: "Deliveries · Lazy Bread Console" };

export default function Page() {
  return <OrdersList />;
}
