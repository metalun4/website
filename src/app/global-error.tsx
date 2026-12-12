"use client";

import { useTransition } from "react";
import "./globals.css";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <html lang="en">
      <body className="bg-background font-sans text-foreground antialiased">
        <title>Error | Barış Aydemir</title>
        <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-16">
          <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
          <p className="mt-3 text-sm leading-6 text-muted">
            An unexpected error interrupted this page. You can retry loading the site.
          </p>
          <div className="mt-6">
            <button
              type="button"
              disabled={pending}
              onClick={() => startTransition(retry)}
              className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted disabled:opacity-50"
            >
              {pending ? "Retrying…" : "Try again"}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
