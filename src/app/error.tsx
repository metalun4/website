"use client";

import Link from "next/link";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export default function RootError({ retry }: { error: unknown; retry: () => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-2xl flex-col justify-center px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        This page could not be loaded right now. Try again or return to the homepage.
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
