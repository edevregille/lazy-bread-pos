import Header from "@/components/Header";
import { requireSession } from "@/lib/auth";

/** Every console page: signed-in users only, with the shared header and menu. */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div className="font-sans bg-gradient-to-br from-gray-50 via-gray-100 to-gray-200 min-h-screen p-3 sm:p-4 md:p-6">
      <Header />
      {children}
    </div>
  );
}
