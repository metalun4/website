"use client";

import Link from "next/link";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export default function FollowCheckerError({ retry }: { error: unknown; retry: () => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <main className="mx-auto max-w-2xl px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        The Instagram Follow Checker encountered an unexpected error. Your files stay on your device; try reloading this tool.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button appearance="portfolio" type="button" disabled={pending} onClick={() => startTransition(retry)}>
          {pending ? "Retrying…" : "Try again"}
        </Button>
        <Button appearance="portfolio" variant="outline" asChild>
          <Link href="/">Back to homepage</Link>
        </Button>
      </div>
    </main>
  );
}
