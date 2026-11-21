"use client";

import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { topicGroupIds, topicQuery, type TopicQueryParams } from "@/lib/topic-stats";
import { useTopicNavigation } from "./topic-navigation";

const GroupState = createContext<{
  group: string;
  toggle: (id: string, open: boolean) => void;
  prepareNavigation: (href: string, id?: string) => void;
} | null>(null);
export const useGroupState = () => useContext(GroupState);

export function GroupStateProvider({ searchGroups, renderedTopic, renderedQuestions, children }: {
  searchGroups: string[];
  renderedTopic: string;
  renderedQuestions?: TopicQueryParams["questions"];
  children: ReactNode;
}) {
  const search = useSearchParams();
  const prepareNavigation = useTopicNavigation(search, renderedTopic, renderedQuestions);
  // An explicit empty selection keeps search results closed across reloads.
  const group = search.has("group") ? topicGroupIds(search.getAll("group")).join(",") || "none" : searchGroups.join(",");
  function toggle(id: string, open: boolean) {
    const next = new URLSearchParams(window.location.search);
    const ids = new Set(topicGroupIds(next.has("group") ? next.getAll("group") : group));
    if (open) ids.add(id); else ids.delete(id);
    next.set("group", [...ids].join(",") || "none");
    window.history.pushState(null, "", `${window.location.pathname}?${next}${window.location.hash}`);
  }
  return <GroupState value={{ group, toggle, prepareNavigation }}>{children}</GroupState>;
}

export function TopicLink({ params, id, ...props }: { params: TopicQueryParams } & Omit<ComponentProps<typeof Link>, "href" | "onNavigate" | "scroll">) {
  const state = useGroupState();
  const group = state?.group ?? params.group;
  const hash = params.topic ? "#konu-detayi" : "";
  const href = `/yks27/tyt/topics${topicQuery({ ...params, group })}${hash}`;
  return <Link {...props} id={id} href={href} scroll={!state} onNavigate={() => state?.prepareNavigation(href, id)} />;
}
