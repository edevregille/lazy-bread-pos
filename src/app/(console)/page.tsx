import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/config/authOptions";
import { SECTIONS } from "@/config/sections";

/** Landing page after sign-in: pick a section. */
export default async function HomePage() {
  const session = await getServerSession(authOptions);
  const firstName = session?.user?.name?.split(" ")[0];

  return (
    <main className="max-w-5xl mx-auto">
      <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1">
        {firstName ? `Hi ${firstName}!` : "Welcome!"}
      </h2>
      <p className="text-gray-600 mb-6 sm:mb-8">Where do you want to go?</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {SECTIONS.map((section) => (
          <Link
            key={section.href}
            href={section.href}
            className="group bg-white/90 backdrop-blur-sm p-5 sm:p-6 rounded-2xl shadow-lg border-2 border-transparent hover:border-blue-500 hover:shadow-xl transition-all duration-200 active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
          >
            <div className="text-4xl mb-3" aria-hidden="true">{section.icon}</div>
            <div className="text-lg sm:text-xl font-bold text-gray-900 group-hover:text-blue-600 transition-colors">
              {section.label}
            </div>
            <p className="text-sm text-gray-500 mt-1">{section.description}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
