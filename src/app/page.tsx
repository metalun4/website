import type { Metadata } from "next";
import Image from "next/image";
import { ArrowDown, ArrowUpRight, FileText, Mail, MapPin } from "lucide-react";
import { ApiMark, LemonMark, MobileMark } from "./project-marks";
import ppImage from "@/assets/baris.jpg";
import { Github, Linkedin } from "@/components/social-icons";
import { CopyEmailButton } from "@/components/copy-email-button";
import { ToolsMenu } from "@/components/tools-menu";
import { portfolioButtonVariants } from "@/components/ui/button";
import { siteDescription, siteName, siteTitle, siteUrl } from "@/lib/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  authors: [{ name: siteName, url: siteUrl }],
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: "/",
    siteName,
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/baris.jpg",
        width: 1080,
        height: 1080,
        alt: "Portrait of Barış Aydemir",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: siteTitle,
    description: siteDescription,
    images: ["/baris.jpg"],
  },
};

const profileJsonLd = {
  "@context": "https://schema.org",
  "@type": "ProfilePage",
  url: siteUrl,
  mainEntity: {
    "@type": "Person",
    name: siteName,
    alternateName: "Baris Aydemir",
    url: siteUrl,
    image: `${siteUrl}/baris.jpg`,
    jobTitle: "Software Developer",
    description: siteDescription,
    email: "mailto:baris@aydemir.website",
    address: {
      "@type": "PostalAddress",
      addressLocality: "İzmir",
      addressCountry: "TR",
    },
    sameAs: [
      "https://github.com/metalun4",
      "https://www.linkedin.com/in/barisaydemir",
    ],
  },
};

const expertise = [
  { title: "Web & mobile", skills: "TypeScript, JavaScript, React, Next.js, React Native, Expo" },
  { title: "Backend & cloud", skills: "Node.js, NestJS, C#, SQL, SQL Server, TypeORM, Docker, AWS" },
  { title: "Machine learning", skills: "Python, PyTorch, TensorFlow, computer vision" },
];

const projects = [
  {
    title: "OpsFlow Mobile",
    description: "Teams can look up a customer’s recipes, create orders and track production plans from their phones.",
    mark: MobileMark,
    stack: "React Native, Expo, TypeScript",
    url: "https://github.com/metalun4/OpsFlow-Production-App",
  },
  {
    title: "OpsFlow API",
    description: "The API links customers, recipes and orders. It checks batch progress before accepting changes to a production plan.",
    mark: ApiMark,
    stack: "NestJS, TypeORM, SQL Server",
    url: "https://github.com/metalun4/OpsFlow-Production-API",
  },
  {
    title: "Lemon Quality",
    description: "A convolutional neural network that grades lemons from photos and recognizes when there’s no lemon in the frame.",
    mark: LemonMark,
    stack: "Python, PyTorch",
    url: "https://github.com/metalun4/lemon_quality",
  },
];

const profiles = [
  { label: "GitHub", url: "https://github.com/metalun4/?utm_source=aydemir.website", icon: Github },
  { label: "LinkedIn", url: "https://linkedin.com/in/barisaydemir/?utm_source=aydemir.website", icon: Linkedin },
];

export default function Home() {
  const currentYear = new Date().getFullYear();

  return (
    <div className="portfolio mx-auto max-w-6xl px-5 sm:px-8 lg:px-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(profileJsonLd).replace(/</g, "\\u003c") }} />
      <a href="#main-content" className="skip-link">Skip to content</a>
      <header className="portfolio-header">
        <a href="#main-content" aria-label="Barış Aydemir, home" className="portfolio-wordmark" translate="no">
          <span className="portfolio-monogram" aria-hidden="true">ba</span>
          <span className="hidden sm:inline">Barış Aydemir</span>
        </a>
        <nav aria-label="Main navigation" className="relative flex flex-wrap items-center">
          <a href="#work" className="portfolio-nav">Projects</a>
          <a href="#expertise" className="portfolio-nav">Skills</a>
          <a href="#about" className="portfolio-nav">About</a>
          <a href="#contact" className="portfolio-nav">Contact</a>
          <ToolsMenu />
        </nav>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section aria-labelledby="intro-heading" className="portfolio-hero">
          <div className="min-w-0">
            <h1 id="intro-heading" className="portfolio-headline" translate="no">Barış Aydemir</h1>
            <p className="portfolio-role">Full-stack developer</p>
          </div>
          <Image
            src={ppImage}
            alt="Portrait of Barış Aydemir"
            width={288}
            height={288}
            sizes="(min-width: 1024px) 288px, (min-width: 768px) 224px, 20vw"
            loading="eager"
            fetchPriority="high"
            placeholder="blur"
            className="portfolio-portrait"
          />
          <p className="portfolio-intro">
            I build web and mobile apps with TypeScript, React and Node.js. My projects range from production planning software to a computer vision model that grades lemons.
          </p>
          <div className="portfolio-actions">
            <a href="#work" className={portfolioButtonVariants()}>View projects <ArrowDown size={16} aria-hidden="true" /></a>
            <a href="/BarisAydemirResumeWS.pdf" target="_blank" rel="noopener noreferrer" className={portfolioButtonVariants({ variant: "outline" })}>
              <FileText size={16} aria-hidden="true" /> Résumé <span className="text-xs text-muted">PDF</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
          <div className="portfolio-links">
            <span className="inline-flex items-center gap-1.5 text-muted"><MapPin size={16} aria-hidden="true" /> İzmir, Türkiye</span>
            {profiles.map(({ label, url, icon: Icon }) => (
              <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="portfolio-text-link">
                <Icon size={16} aria-hidden="true" />{label}<span className="sr-only"> (opens in a new tab)</span>
              </a>
            ))}
            <a className="portfolio-text-link" href="mailto:baris@aydemir.website"><Mail size={16} aria-hidden="true" /> Email</a>
          </div>
        </section>

        <section id="work" aria-labelledby="work-heading" className="portfolio-section">
          <div className="flex flex-wrap items-center justify-between gap-x-4 pb-4">
            <h2 id="work-heading" className="portfolio-section-title">Selected projects</h2>
            <a href="https://github.com/metalun4/?utm_source=aydemir.website" target="_blank" rel="noopener noreferrer" className="portfolio-text-link inline-flex min-h-11 items-center gap-1.5 text-sm text-accent">
              All repositories <ArrowUpRight size={16} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
          {projects.map(({ title, description, mark: Mark, stack, url }) => (
            <article key={title} className="portfolio-project">
              <Mark />
              <div>
                <h3 className="text-xl font-semibold tracking-tight" translate="no">{title}</h3>
                <p className="mt-1 text-sm text-accent" translate="no">{stack}</p>
              </div>
              <p className="portfolio-description">{description}</p>
              <a href={url} target="_blank" rel="noopener noreferrer" className="portfolio-source portfolio-text-link">
                <Github size={16} aria-hidden="true" /> View source <ArrowUpRight size={15} aria-hidden="true" />
                <span className="sr-only"> for {title} on GitHub (opens in a new tab)</span>
              </a>
            </article>
          ))}
        </section>

        <section id="expertise" aria-labelledby="expertise-heading" className="portfolio-section portfolio-split">
          <h2 id="expertise-heading" className="portfolio-section-title">Technical skills</h2>
          <dl className="portfolio-skills">
            {expertise.map(({ title, skills }) => (
              <div key={title}>
                <dt className="font-medium">{title}</dt>
                <dd className="text-muted">{skills}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="about" aria-labelledby="about-heading" className="portfolio-section portfolio-split">
          <h2 id="about-heading" className="portfolio-section-title">About me</h2>
          <div className="max-w-[65ch] space-y-3 leading-relaxed text-muted">
            <p>What happens when someone edits a production plan after a batch has already started?</p>
            <p>That’s the kind of question I work on in industrial automation and software development. For OpsFlow, I built both the mobile interface for editing plans and the API that checks batch progress.</p>
            <p>I’m based in İzmir, Türkiye. I also work on computer vision, hold a TensorFlow certification and use PyTorch to train image classifiers.</p>
          </div>
        </section>

        <section id="contact" aria-labelledby="contact-heading" className="portfolio-section portfolio-contact">
          <div>
            <h2 id="contact-heading" className="portfolio-section-title">Get in touch</h2>
            <p className="mt-2 text-sm leading-6">Have a role in mind or a question about my work?</p>
          </div>
          <div className="min-w-0">
            <a href="mailto:baris@aydemir.website" className="portfolio-email portfolio-text-link">
              <span className="min-w-0 break-words">baris@aydemir.website</span><ArrowUpRight size={21} className="shrink-0" aria-hidden="true" />
            </a>
            <CopyEmailButton />
          </div>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-border py-5 text-xs leading-6 text-subtle">
        <p>© {currentYear} Barış Aydemir</p>
        <a target="_blank" rel="noopener noreferrer" href="https://github.com/metalun4/website" className="portfolio-text-link inline-flex min-h-11 items-center gap-1.5">View this site’s source <ArrowUpRight size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
      </footer>
    </div>
  );
}
