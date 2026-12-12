import type { Metadata } from "next";
import { ArrowDown } from "lucide-react";
import { ToolNavigation } from "@/components/tool-navigation";
import { instagramFollowCheckerPath, siteName, siteUrl } from "@/lib/site";
import { FollowChecker } from "./follow-checker";
import { DownloadGuide, FollowCheckerGuide } from "./follow-checker-guide";
import styles from "./checker.module.css";

const name = "Instagram Follow Checker";
const title = `${name} | Who Doesn’t Follow Back`;
const description = "Compare Instagram followers and following JSON files to see who doesn’t follow you back. Free, private, and processed in your browser. No login required.";
const canonicalUrl = `${siteUrl}${instagramFollowCheckerPath}`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: canonicalUrl },
  openGraph: { title, description, url: canonicalUrl, siteName, locale: "en_US", type: "website" },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [{ url: `${canonicalUrl}/opengraph-image`, alt: name }],
  },
};

const checkerJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name,
  url: canonicalUrl,
  description,
  inLanguage: "en",
  applicationCategory: "UtilitiesApplication",
  browserRequirements: "Requires JavaScript and the File API.",
  isAccessibleForFree: true,
};

export default function InstagramFollowCheckerPage() {
  return (
    <div className="portfolio mx-auto max-w-6xl px-4 sm:px-8 lg:px-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(checkerJsonLd).replace(/</g, "\\u003c") }} />
      <a className="skip-link" href="#main-content">Skip to content</a>
      <ToolNavigation language="en" />

      <main id="main-content" tabIndex={-1}>
        <header className={styles.heading}>
          <h1>{name}</h1>
          <p>See who doesn’t follow you back by comparing the two lists in your Instagram export.</p>
          <a href="#download-instagram-data" className={styles.jump}>
            How to get your JSON files <ArrowDown size={15} aria-hidden="true" />
          </a>
        </header>

        <div className={styles.workspace}>
          <FollowChecker />
          <DownloadGuide />
        </div>
        <FollowCheckerGuide />
      </main>
    </div>
  );
}
