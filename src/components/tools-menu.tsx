"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, UsersRound } from "lucide-react";
import { pharmacyIcon } from "@/lib/pharmacy-icon";
import { instagramFollowCheckerPath, pharmacyPath } from "@/lib/site";

const tools = [
  {
    href: pharmacyPath,
    label: "Nöbetçi Eczane Bul",
    lang: "tr",
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <rect width={24} height={24} rx={5} fill={pharmacyIcon.red} />
        <path d={pharmacyIcon.path} fill={pharmacyIcon.white} transform="translate(3 3) scale(.75)" />
      </svg>
    ),
  },
  {
    href: instagramFollowCheckerPath,
    label: "Instagram Follow Checker",
    lang: "en",
    icon: <UsersRound size={18} className="shrink-0 text-accent" aria-hidden="true" />,
  },
];

function closeAndFocusTrigger(menu: HTMLDetailsElement) {
  menu.open = false;
  menu.querySelector("summary")?.focus();
}

export function ToolsMenu({ label = "Tools", currentPath }: { label?: string; currentPath?: string }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;

    const dismissOnOutsidePress = (event: PointerEvent) => {
      if (menu.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };

    document.addEventListener("pointerdown", dismissOnOutsidePress);
    return () => document.removeEventListener("pointerdown", dismissOnOutsidePress);
  }, []);

  return (
    <details
      ref={menuRef}
      className="portfolio-tools"
      onBlur={({ currentTarget, relatedTarget }) => {
        if (relatedTarget && !currentTarget.contains(relatedTarget)) currentTarget.open = false;
      }}
      onKeyDown={event => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        closeAndFocusTrigger(event.currentTarget);
      }}
    >
      <summary className="portfolio-nav">
        {label} <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <ul className="absolute end-0 top-full z-10 w-max max-w-full rounded-xl border border-border bg-surface p-1">
        {tools.map(tool => {
          const isCurrent = (currentPath ?? pathname) === tool.href;
          return (
            <li key={tool.href}>
              {/* The map needs the document policy served on its own route. */}
              <a
                href={tool.href}
                lang={tool.lang}
                aria-current={isCurrent ? "page" : undefined}
                onClick={event => {
                  if (!isCurrent || !menuRef.current || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  closeAndFocusTrigger(menuRef.current);
                }}
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 hover:bg-accent-soft hover:text-accent aria-[current=page]:bg-accent-soft"
              >
                {tool.icon}
                {tool.label}
              </a>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
