"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  CheckSquare,
  FolderKanban,
  Megaphone,
  Menu,
} from "lucide-react";

const TABS = [
  { label: "Home", href: "/dashboard", icon: LayoutDashboard },
  { label: "Tasks", href: "/tasks", icon: CheckSquare },
  { label: "Projects", href: "/projects", icon: FolderKanban },
  { label: "Alerts", href: "/announcements", icon: Megaphone },
];

export default function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)]"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="grid grid-cols-5 h-16 max-w-lg mx-auto px-1">
        {TABS.map((tab) => {
          const active =
            pathname === tab.href ||
            (tab.href !== "/dashboard" && pathname.startsWith(tab.href));
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                active
                  ? "text-indigo-600 font-bold"
                  : "text-slate-500 hover:text-slate-800 font-medium"
              }`}
            >
              <div
                className={`p-1.5 rounded-xl transition-all ${
                  active ? "bg-indigo-50 text-indigo-600" : ""
                }`}
              >
                <Icon size={18} strokeWidth={active ? 2.4 : 2} />
              </div>
              <span className="text-[10px] leading-none">{tab.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("toggleSidebar"))}
          className="flex flex-col items-center justify-center gap-0.5 text-slate-500 hover:text-slate-800 font-medium cursor-pointer"
          aria-label="Open Full Menu"
        >
          <div className="p-1.5 rounded-xl">
            <Menu size={18} />
          </div>
          <span className="text-[10px] leading-none">More</span>
        </button>
      </div>
    </nav>
  );
}
