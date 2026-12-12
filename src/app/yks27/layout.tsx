import type { Metadata } from "next";
import { session } from "@/lib/session";
import { AccountBar } from "./tyt/account-bar";
import { TooltipProvider } from "@/components/ui/tooltip";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function YksLayout({ children }: { children: React.ReactNode }) {
  let current: Awaited<ReturnType<typeof session>> = null;
  try {
    current = await session();
  } catch {
    // Allow segment pages and src/app/yks27/error.tsx to surface recovery UI if SQLite is temporarily unavailable.
    current = null;
  }
  return <div className="yks" lang="tr">
    <a href="#yks-content" className="skip-link">İçeriğe geç</a>
    <TooltipProvider>
      <AccountBar admin={current?.role === "admin"} signedIn={Boolean(current)} />
      {children}
    </TooltipProvider>
  </div>;
}
