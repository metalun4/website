"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { Check, CircleAlert, FileJson, Files, GitCompareArrows, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  compareInstagramExports,
  type InstagramComparison,
  type InstagramExportKind,
  type InstagramFileResult,
} from "@/lib/instagram-follow-checker";
import styles from "./checker.module.css";
import { ComparisonResults } from "./comparison-results";
import type { InstagramFileRequest, InstagramFileResponse } from "./instagram-files.worker";

type Selection = { id: number; names: string[] } & (InstagramFileResult | { status: "reading" });
type Selections = Record<InstagramExportKind, Selection | null>;

const emptySelections: Selections = { followers: null, following: null };
const readerUnavailable = "The local file reader couldn’t start. Reload this page and try again.";

function FilePicker({ kind, selection, onSelect, inputRef }: {
  kind: InstagramExportKind;
  selection: Selection | null;
  onSelect: (kind: InstagramExportKind, files: File[]) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [dragging, setDragging] = useState(false);
  const multiple = kind === "followers";
  const title = multiple ? "Followers" : "Following";
  const fileInputId = `instagram-${kind}`;
  const hintId = `${fileInputId}-hint`;
  const errorId = `${fileInputId}-error`;
  const hasError = selection?.status === "error";
  const badFile = hasError && selection.fileIndex !== undefined ? selection.names[selection.fileIndex] : null;
  const ready = selection?.status === "ready";
  const FileIcon = ready ? Check : multiple ? Files : FileJson;
  const action = multiple ? "Choose follower files" : "Choose following file";

  return (
    <div
      className={styles.picker}
      role="group"
      aria-labelledby={`${fileInputId}-title`}
      data-state={dragging ? "dragging" : selection?.status}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          setDragging(false);
        }
      }}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        onSelect(kind, Array.from(event.dataTransfer.files));
      }}
    >
      <div className={styles.fileRow}>
        <FileIcon className={styles.fileIcon} size={24} aria-hidden="true" />
        <div className="min-w-0">
          <h3 id={`${fileInputId}-title`}>{title}</h3>
          <p id={hintId} className={ready ? "sr-only" : "mt-1 text-sm text-muted"}>
            {multiple ? <>All <code translate="no">followers_*.json</code> files</> : <code translate="no">following.json</code>}
          </p>
          {selection && (
            <ul aria-label={multiple ? "Selected follower files" : "Selected following files"} className={styles.filenames} translate="no">
              {selection.names.map((name, index) => <li key={index}><bdi>{name}</bdi></li>)}
            </ul>
          )}
        </div>
        <div className={styles.choose}>
          <input
            ref={inputRef}
            id={fileInputId}
            type="file"
            accept=".json,application/json"
            multiple={multiple}
            aria-describedby={hasError ? `${hintId} ${errorId}` : hintId}
            aria-invalid={hasError || undefined}
            className="sr-only"
            onChange={event => {
              onSelect(kind, Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
          <label htmlFor={fileInputId}>{action}</label>
        </div>
      </div>
      <p role="status" className={styles.status}>
        {selection?.status === "reading" && "Reading files…"}
        {selection?.status === "ready" && (
          <>
            {selection.data.usernames.size.toLocaleString("en")} unique {selection.data.usernames.size === 1 ? "account" : "accounts"}
            {selection.data.skipped > 0 && ` · Skipped ${selection.data.skipped.toLocaleString("en")} ${selection.data.skipped === 1 ? "entry" : "entries"} with missing or invalid usernames. Counts may be incomplete.`}
          </>
        )}
      </p>
      {hasError && (
        <div id={errorId} role="alert" className={styles.error}>
          <CircleAlert size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <p className="min-w-0 wrap-anywhere">
            {badFile && selection.names.length > 1 && <><strong translate="no"><bdi>{badFile}</bdi></strong>{". "}</>}
            {selection.message}
          </p>
        </div>
      )}
    </div>
  );
}

export function FollowChecker() {
  const [selections, setSelections] = useState<Selections>(emptySelections);
  const [comparison, setComparison] = useState<{ id: number; data: InstagramComparison } | null>(null);
  const [cleared, setCleared] = useState(false);
  const worker = useRef<Worker | null>(null);
  const nextId = useRef(0);
  const followersInput = useRef<HTMLInputElement>(null);

  function startWorker(): Worker | null {
    if (worker.current) return worker.current;
    let reader: Worker;
    try {
      // Load the first-party worker with the page. Selected files are only sent to this worker in memory.
      reader = new Worker(new URL("./instagram-files.worker.ts", import.meta.url), { type: "module" });
    } catch {
      return null;
    }

    const failPendingReads = () => {
      if (worker.current === reader) worker.current = null;
      reader.terminate();
      setSelections(current => {
        const updated = { ...current };
        for (const kind of ["followers", "following"] as const) {
          const selection = current[kind];
          if (selection?.status === "reading") {
            updated[kind] = { id: selection.id, names: selection.names, status: "error", message: readerUnavailable };
          }
        }
        return updated;
      });
    };

    reader.onmessage = ({ data: { kind, id, result } }: MessageEvent<InstagramFileResponse>) => {
      setSelections(current => {
        const selection = current[kind];
        if (selection?.id !== id || selection.status !== "reading") return current;
        return { ...current, [kind]: { id, names: selection.names, ...result } };
      });
    };

    reader.onerror = event => {
      event.preventDefault();
      failPendingReads();
    };
    reader.onmessageerror = () => {
      failPendingReads();
    };

    worker.current = reader;
    return reader;
  }

  useEffect(() => {
    startWorker();
    return () => {
      const active = worker.current;
      worker.current = null;
      active?.terminate();
    };
  }, []);

  function selectFiles(kind: InstagramExportKind, files: File[]) {
    if (!files.length) return;
    const activeWorker = startWorker();
    const id = ++nextId.current;
    const names = files.map(file => file.name);
    const error = kind === "following" && files.length > 1
      ? "Choose only following.json for this list."
      : !activeWorker ? readerUnavailable : null;
    const selection: Selection = error
      ? { id, names, status: "error", message: error }
      : { id, names, status: "reading" };
    setSelections(current => ({ ...current, [kind]: selection }));
    setComparison(null);
    setCleared(false);
    if (!error) activeWorker?.postMessage({ type: "read", kind, id, files } satisfies InstagramFileRequest);
  }

  function clear() {
    worker.current?.postMessage({ type: "clear" } satisfies InstagramFileRequest);
    setSelections(emptySelections);
    setComparison(null);
    setCleared(true);
    followersInput.current?.focus();
  }

  const { followers, following } = selections;
  const canCompare = followers?.status === "ready" && following?.status === "ready";

  return (
    <>
      <section aria-labelledby="compare-heading" className={styles.compare}>
        <h2 id="compare-heading">Compare your files</h2>
        <p className={styles.intro}>Use both lists from the same export.<span className={styles.dragHint}> You can also drag and drop files.</span></p>
        <div className={styles.fields}>
          <FilePicker kind="followers" selection={followers} onSelect={selectFiles} inputRef={followersInput} />
          <FilePicker kind="following" selection={following} onSelect={selectFiles} />
        </div>
        <div className={styles.actions}>
          <Button
            appearance="portfolio"
            type="button"
            disabled={!canCompare}
            onClick={() => {
              if (canCompare) setComparison({ id: ++nextId.current, data: compareInstagramExports(followers.data, following.data) });
            }}
          >
            <GitCompareArrows size={17} aria-hidden="true" /> Compare
          </Button>
          <Button
            appearance="portfolio"
            variant="outline"
            type="button"
            disabled={!followers && !following}
            onClick={clear}
          >
            Clear
          </Button>
          <p role="status" className="sr-only">
            {cleared && "Files and results cleared."}
            {comparison && `Comparison complete. ${comparison.data.notFollowingBack.length.toLocaleString("en")} accounts not following back.`}
          </p>
        </div>
        <p id="privacy-and-security" className={styles.privacy}>
          <ShieldCheck size={17} aria-hidden="true" />
          Your files stay on this device. No upload or sign-in required.
        </p>
        <noscript><p className="px-4 pb-4 text-sm text-muted sm:px-6">Enable JavaScript to compare files in your browser.</p></noscript>
      </section>
      {comparison && <ComparisonResults key={comparison.id} comparison={comparison.data} />}
    </>
  );
}
