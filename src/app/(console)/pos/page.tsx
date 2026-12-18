import type { Metadata } from "next";
import PosView from "@/components/PosView";

export const metadata: Metadata = { title: "Point of Sale · Lazy Bread Console" };

export default function Page() {
  return <PosView />;
}
