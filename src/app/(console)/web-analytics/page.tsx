import type { Metadata } from "next";
import WebAnalyticsView from "@/components/WebAnalyticsView";

export const metadata: Metadata = { title: "Web Analytics · Lazy Bread Console" };

export default function Page() {
  return <WebAnalyticsView />;
}
