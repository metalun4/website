"use client";

import { useLayoutEffect, useRef, type ComponentProps } from "react";
import Link from "next/link";
import type { ReadonlyURLSearchParams } from "next/navigation";
import { isUuid, type TopicQueryParams } from "@/lib/topic-stats";

type Anchor = { type: "anchor"; id: string; top: number };
type Destination = Anchor | { type: "topic"; id: string } | { type: "report" };
type TopicHistory = { openedFrom?: Anchor; focus?: Destination };
const historyKey = "yksTopicNavigation";
const detailHeadingId = "konu-detayi-baslik";
let renderedTopicReport = false;

function readHistory(): TopicHistory | undefined {
  return window.history.state?.[historyKey];
}

function writeHistory(entry: TopicHistory) {
  // Keep Next's route state and attach restoration to this entry without changing its URL.
  window.history.replaceState({ ...window.history.state, [historyKey]: entry }, "");
}

function captureAnchor(id: string | undefined): Anchor | undefined {
  const element = id ? document.getElementById(id) : null;
  if (element) return { type: "anchor", id: element.id, top: element.getBoundingClientRect().top };
}

function focusDestination(destination: Destination) {
  const anchor = destination.type === "anchor" ? document.getElementById(destination.id) : null;
  if (anchor?.getClientRects().length && destination.type === "anchor") {
    const { top, height } = anchor.getBoundingClientRect();
    const targetTop = Math.min(Math.max(4, destination.top), Math.max(4, window.innerHeight - height - 4));
    anchor.focus({ preventScroll: true });
    window.scrollBy({ top: top - targetTop, behavior: "instant" });
    return;
  }

  const detailHeading = destination.type === "topic" ? document.getElementById(detailHeadingId) : null;
  const heading = detailHeading && destination.type === "topic" && detailHeading.dataset.topicId === destination.id
    ? detailHeading : document.getElementById("yks-content");
  if (!heading) return;
  heading.focus({ preventScroll: true });
  const { top, bottom } = heading.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight) heading.scrollIntoView({ block: "start", behavior: "instant" });
}

export function useTopicNavigation(search: ReadonlyURLSearchParams, renderedTopic: string, renderedQuestions: TopicQueryParams["questions"]) {
  const pending = useRef<{ href: string; entry: TopicHistory } | null>(null);
  const previous = useRef<{ url: URL; openedFrom?: Anchor; initial: boolean } | null>(null);
  const traversed = useRef(false);

  useLayoutEffect(() => {
    function handleTraversal() {
      pending.current = null;
      traversed.current = true;
    }
    window.addEventListener("popstate", handleTraversal);
    return () => window.removeEventListener("popstate", handleTraversal);
  }, []);

  useLayoutEffect(() => {
    const url = new URL(window.location.href);
    const rawTopic = search.get("topic") ?? "";
    const topic = isUuid(rawTopic) ? rawTopic.toLowerCase() : "";
    const questions = search.get("questions") === "missed" ? "missed" : undefined;
    // Traversal may update the URL while the server content for that entry is still loading.
    if (topic !== renderedTopic || questions !== renderedQuestions) return;
    const from = previous.current;
    const sameTopic = Boolean(topic && topic === from?.url.searchParams.get("topic")?.toLowerCase());
    const sameQuestions = search.get("questions") === from?.url.searchParams.get("questions");
    const intent = pending.current?.href === url.href ? pending.current.entry : null;
    const isTraversal = traversed.current;
    pending.current = null;
    traversed.current = false;

    let entry = readHistory();
    if (intent) {
      entry = intent;
      writeHistory(entry);
    } else if (!entry && !isTraversal && sameTopic && from?.openedFrom) {
      // Sorting, changing range or toggling rows may create another entry for the same topic.
      entry = { openedFrom: from.openedFrom };
      writeHistory(entry);
    }
    const documentNavigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const initialUrl = documentNavigation ? URL.parse(documentNavigation.name) : null;
    const initial = !isTraversal && (from?.initial && from.url.href === url.href
      || !renderedTopicReport && initialUrl?.pathname === url.pathname && initialUrl.search === url.search);
    renderedTopicReport = true;
    previous.current = { url, openedFrom: entry?.openedFrom, initial };

    let destination = entry?.focus;
    if (initial && documentNavigation?.type !== "back_forward") {
      // Native restoration owns reloads. A newly opened shared hash can announce its heading.
      destination = !entry && documentNavigation?.type === "navigate" && topic && url.hash === "#konu-detayi"
        ? { type: "topic", id: topic } : undefined;
    }
    if (!destination) return;
    if (!intent && from && from.url.href !== url.href) {
      if (sameTopic && sameQuestions) return;
      if (!topic && !from.url.searchParams.has("topic")) return;
    }

    const target = destination;
    // The next frame follows both the rendered content and native history scroll restoration.
    const frame = requestAnimationFrame(() => {
      if (window.location.href === url.href) focusDestination(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [search, renderedTopic, renderedQuestions]);

  return function prepareNavigation(href: string, id?: string) {
    const url = new URL(href, window.location.href);
    const topic = url.searchParams.get("topic");
    const current = readHistory();
    const origin = captureAnchor(id);
    const entry: TopicHistory = topic
      ? { openedFrom: origin ?? current?.openedFrom, focus: { type: "topic", id: topic } }
      : { focus: current?.openedFrom ?? { type: "report" } };

    if (url.href === window.location.href) {
      writeHistory(entry);
      if (previous.current) previous.current.openedFrom = entry.openedFrom;
      if (entry.focus) focusDestination(entry.focus);
      return;
    }
    if (origin) writeHistory({ ...current, focus: origin });
    pending.current = { href: url.href, entry };
  };
}

export function DrilldownExamLink({ id, ...props }: Omit<ComponentProps<typeof Link>, "onNavigate" | "id"> & { id: string }) {
  return <Link {...props} id={id} onNavigate={() => {
    const anchor = captureAnchor(id);
    if (anchor) writeHistory({ ...readHistory(), focus: anchor });
  }} />;
}
