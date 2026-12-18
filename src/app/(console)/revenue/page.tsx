import type { Metadata } from "next";
import RevenueView from "@/components/RevenueView";

export const metadata: Metadata = { title: "Revenue · Lazy Bread Console" };

export default function Page() {
  return <RevenueView />;
}
