import Link from "next/link";
import { ToolsMenu } from "./tools-menu";

export function ToolNavigation({ language }: { language: "en" | "tr" }) {
  const turkish = language === "tr";
  return (
    <nav aria-label={turkish ? "Site gezinmesi" : "Site navigation"} className="relative z-20 flex items-center justify-between gap-3 border-b border-border py-2 text-sm sm:py-3">
      <Link href="/" prefetch={false} className="portfolio-wordmark">
        <span className="portfolio-monogram" aria-hidden="true" translate="no">ba</span>
        {turkish ? "Ana sayfa" : "Home"}
      </Link>
      <ToolsMenu label={turkish ? "Araçlar" : "Tools"} />
    </nav>
  );
}
