"use client";

import Link from "next/link";
import { commonHref, scopeFromTrack, scopeHref } from "@/lib/yks-scope";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from "@/components/ui/sheet";

export function SectionNav({ admin, onNavigate }: { admin: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const ayt = pathname.startsWith("/yks27/ayt") || search.get("exam") === "ayt";
  const track = scopeFromTrack(search.get("track") ?? undefined);
  const scope = ayt ? track : "tyt";
  const links = [
    { href: commonHref(scope, "/yks27"), label: "Genel bakış" },
    { href: "/yks27/tyt", label: "TYT denemeleri" },
    { href: scopeHref(track, ""), label: "AYT denemeleri" },
    { href: scopeHref(scope, "dashboard"), label: "Gelişim paneli" },
    { href: scopeHref(scope, "topics"), label: "Konu başarısı" },
    { href: scopeHref(scope, "study"), label: "İşlenen konular" },
    ...(admin ? [{ href: commonHref(scope, "/yks27/admin"), label: "Yönetim" }] : []),
  ];
  return <nav aria-label="YKS sayfaları" className="yks-navigation">
    {links.map(link => {
      const path = link.href.split("?")[0];
      const examDetail = (path === "/yks27/ayt" || path === "/yks27/tyt") && pathname.startsWith(path + "/") && /^\/yks27\/(?:tyt|ayt)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pathname);
      const nestedAdmin = path === "/yks27/admin" && pathname.startsWith("/yks27/admin/");
      const current = pathname === path || nestedAdmin ? "page" : examDetail ? "location" : undefined;
      return <Link key={link.href} href={link.href} aria-current={current} onClick={onNavigate}>{link.label}</Link>;
    })}
  </nav>;
}

export function MobileNav({ admin }: { admin: boolean }) {
  const [open, setOpen] = useState(false);
  return <div className="yks-mobile-menu"><Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button variant="ghost" size="icon" aria-label="Gezinme menüsünü aç"><Menu aria-hidden="true" /></Button></SheetTrigger>
    <SheetContent side="left" lang="tr" className="yks yks-sheet">
      <SheetHeader><SheetTitle>YKS 2027</SheetTitle><SheetDescription>Çalışma alanın</SheetDescription></SheetHeader>
      <SectionNav admin={admin} onNavigate={() => setOpen(false)} />
    </SheetContent>
  </Sheet></div>;
}
