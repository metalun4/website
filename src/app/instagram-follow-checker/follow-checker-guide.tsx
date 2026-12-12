import { ArrowUpRight, ChevronDown } from "lucide-react";
import styles from "./checker.module.css";

const questions = [
  {
    id: "what-it-does",
    question: "What is an Instagram Follow Checker?",
    answer: "It compares the accounts you follow with the accounts that follow you. You get a searchable list of people you follow who don’t appear in your followers list.",
  },
  {
    id: "how-to-compare",
    question: "Which JSON files do I need?",
    answer: "Choose every numbered followers file together, then select following.json from the same export. Select Compare to see the results. If Instagram gave you HTML files, request a new export in JSON format.",
  },
  {
    id: "results-limitations",
    question: "Can I see who unfollowed me?",
    answer: "The lists show who followed you when Instagram prepared the export. Someone missing from your followers list might never have followed you. To see a newer snapshot, request another export.",
  },
  {
    question: "Do I need to sign in or share my password?",
    answer: "You only need to sign in to Instagram to request the export. This checker is free and never asks for your password.",
  },
  {
    question: "Where do my files go?",
    answer: "Your browser reads the files locally. Nothing is uploaded to a server. Choose Clear, refresh the page or close the tab to remove the lists and results from memory.",
  },
  {
    question: "Does this work with private Instagram accounts?",
    answer: "Yes. The checker works with lists exported from your own account, whether your profile is public or private.",
  },
  {
    question: "Can I use the tool on mobile?",
    answer: "Yes. Unzip the export in your phone’s files app, then use the two file pickers in your browser.",
  },
];

export function DownloadGuide() {
  return (
    <section aria-labelledby="download-instagram-data" className={styles.guide}>
      <h2 id="download-instagram-data" tabIndex={-1}>How to download Instagram followers and following data</h2>
      <ol>
        <li>
          <strong>Open Accounts Center</strong>
          <p>Start an information export and select your Instagram profile.</p>
        </li>
        <li>
          <strong>Choose followers and following</strong>
          <p>Use the full date range and select <b>JSON</b> as the file format. Request a download to your device.</p>
        </li>
        <li>
          <strong>Unzip the download</strong>
          <p>Find <code translate="no">followers_1.json</code> and <code translate="no">following.json</code>. Keep any extra numbered followers files together.</p>
        </li>
      </ol>
      <a href="https://help.instagram.com/181231772500920/" target="_blank" rel="noopener noreferrer" className="portfolio-text-link">
        Instagram’s export instructions <ArrowUpRight size={16} aria-hidden="true" />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </section>
  );
}

export function FollowCheckerGuide() {
  return (
    <section aria-labelledby="follow-checker-faq" className={styles.faq}>
      <h2 id="follow-checker-faq">Frequently asked questions</h2>
      <div>
        {questions.map(({ id, question, answer }) => (
          <details key={question} id={id}>
            <summary>
              <h3>{question}</h3>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
