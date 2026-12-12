import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import styles from "./checker.module.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { instagramProfileUrl, type InstagramComparison } from "@/lib/instagram-follow-checker";

const pageSize = 50;

export function ComparisonResults({ comparison }: { comparison: InstagramComparison }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const { followers, following, followingBack, notFollowingBack } = comparison;
  const search = query.trim().replace(/^@/, "").toLowerCase();
  const matches = useMemo(() => search
    ? notFollowingBack.filter(username => username.toLowerCase().includes(search))
    : notFollowingBack, [search, notFollowingBack]);
  const start = page * pageSize;
  const end = Math.min(start + pageSize, matches.length);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);

  return (
    <section aria-labelledby="comparison-results" className={styles.results}>
      <h2 id="comparison-results" ref={heading} tabIndex={-1} className="scroll-mt-6">
        Comparison results
      </h2>
      <dl className={styles.totals}>
        {[
          { label: "Followers", value: followers },
          { label: "Following", value: following },
          { label: "Following back", value: followingBack },
          { label: "Not following back", value: notFollowingBack.length },
        ].map(({ label, value }) => (
          <div key={label}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{value.toLocaleString("en")}</dd>
          </div>
        ))}
      </dl>
      {following > 0 && (
        <div aria-hidden="true" className={styles.ratio}>
          <span style={{ width: `${100 * followingBack / following}%` }} />
        </div>
      )}
      {notFollowingBack.length === 0 ? (
        <p className="mt-5 text-sm leading-6 text-muted">
          {following === 0 ? "Your export shows that you follow 0 accounts." : "Everyone you follow also follows you back in this export."}
        </p>
      ) : (
        <div className="mt-6">
          <div className={styles.searchRow}>
            <div>
              <h3 className="text-lg font-semibold tracking-tight">Accounts not following back</h3>
              <p className="mt-1 text-sm leading-6 text-muted">Profiles open on Instagram in a new tab.</p>
            </div>
            <label htmlFor="instagram-search" className="sr-only">Search usernames</label>
            <div className="relative">
              <Search size={17} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden="true" />
              <Input
                id="instagram-search"
                type="search"
                value={query}
                onChange={event => { setQuery(event.currentTarget.value); setPage(0); }}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Search usernames"
                className="h-auto min-h-12 border-subtle bg-surface py-2 ps-9 pe-3 transition-none placeholder:text-subtle focus-visible:border-subtle focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent md:text-base dark:bg-surface"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <p role="status" className="text-muted">
              {matches.length === 0
                ? "No usernames match your search. Try a different name."
                : `Showing ${(start + 1).toLocaleString("en")}–${end.toLocaleString("en")} of ${matches.length.toLocaleString("en")}`}
            </p>
            {matches.length > pageSize && (
              <div className="flex gap-2" role="group" aria-label="Result pages">
                <Button appearance="portfolio" variant="outline" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <Button appearance="portfolio" variant="outline" type="button" disabled={end === matches.length} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            )}
          </div>
          {matches.length > 0 && (
            <ul aria-label="Accounts not following back" className={styles.accounts}>
              {matches.slice(start, end).map(username => {
                const profileUrl = instagramProfileUrl(username);
                return (
                  <li key={username} className="min-w-0 text-sm font-medium wrap-anywhere" translate="no">
                    {profileUrl ? (
                      <a href={profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="portfolio-text-link">
                        <span>@{username}</span>
                        <ArrowUpRight size={16} className="shrink-0 text-subtle" aria-hidden="true" />
                        <span className="sr-only" translate="yes"> on Instagram (opens in a new tab)</span>
                      </a>
                    ) : <span className="inline-flex min-h-11 items-center py-2">@{username}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
