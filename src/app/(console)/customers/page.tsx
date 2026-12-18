import type { Metadata } from "next";
import CustomersList from "@/components/CustomersList";

export const metadata: Metadata = { title: "Customers · Lazy Bread Console" };

export default function Page() {
  return <CustomersList />;
}
