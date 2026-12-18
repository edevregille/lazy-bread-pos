"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import MenuDropdown from "./MenuDropdown";
import { SECTIONS } from "@/config/sections";

export default function Header() {
  const pathname = usePathname();
  const current = SECTIONS.find((s) => pathname === s.href || pathname.startsWith(`${s.href}/`));

  return (
    <header className="flex items-center justify-between p-4 sm:p-6 mb-4 sm:mb-6">
      <div className="flex items-center gap-3 min-w-0">
        {/* Logo and title go back to the section tiles */}
        <Link href="/" className="flex items-center gap-3 shrink-0" aria-label="Home">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-blue-600 to-blue-700 rounded-xl flex items-center justify-center shadow-lg">
            <span className="text-white text-xl sm:text-2xl font-bold">🍞</span>
          </div>
          <h1 className="hidden sm:block text-xl sm:text-3xl font-bold bg-gradient-to-r from-gray-900 to-gray-700 bg-clip-text text-transparent">
            Lazy Bread Console
          </h1>
        </Link>
        {current && (
          <span className="flex items-center gap-2 text-lg sm:text-2xl font-semibold text-gray-500 truncate">
            <span aria-hidden="true" className="text-gray-300">/</span>
            {current.label}
          </span>
        )}
      </div>

      <MenuDropdown activeHref={current?.href} />
    </header>
  );
}
