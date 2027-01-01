"use client";

import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import TopBar from "./TopBar";
import ChatbotButton from "./ChatbotButton";
import MobileBottomNav from "./MobileBottomNav";
import PwaInstallPrompt from "./PwaInstallPrompt";
import { ProgramProvider } from "@/context/ProgramContext";

export default function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isStandalonePage =
    pathname === "/login" ||
    pathname === "/login-manager" ||
    pathname === "/login-member" ||
    pathname.includes("login") ||
    pathname.startsWith("/calender") ||
    pathname.startsWith("/calendar");

  if (isStandalonePage) {
    return (
      <main className="min-h-[100dvh]">
        {children}
        <PwaInstallPrompt />
      </main>
    );
  }

  return (
    <ProgramProvider>
      <div className="flex h-[100dvh] bg-[#f8f8f7] overflow-hidden">
        <Sidebar />
        <div className="flex flex-col flex-1 min-w-0 overflow-hidden md:ml-[240px]">
          <TopBar />
          <main className="flex-1 overflow-y-auto overflow-x-hidden pb-20 md:pb-0">
            {children}
          </main>
        </div>
        <MobileBottomNav />
        <ChatbotButton />
        <PwaInstallPrompt />
      </div>
    </ProgramProvider>
  );
}
