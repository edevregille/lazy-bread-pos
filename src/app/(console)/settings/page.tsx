import type { Metadata } from "next";
import SettingsPanel from "@/components/SettingsPanel";

export const metadata: Metadata = { title: "Settings · Lazy Bread Console" };

export default function Page() {
  return <SettingsPanel />;
}
