"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db/connection";
import { assignTopicGroup, persistTopicAlias, removeTopicAlias } from "@/lib/db/topic-analysis";
import { requireAdmin } from "@/lib/session";
import { isUuid } from "@/lib/topic-stats";
import { topicSubjectAllowed } from "@/lib/topic-view";

function destination(form: FormData, notice: string, hash = "") {
  const params = new URLSearchParams();
  const scope = form.get("scope");
  if (scope === "say" || scope === "ea") {
    params.set("exam", "ayt");
    params.set("track", scope);
  }
  const subject = String(form.get("subject") ?? "");
  const q = String(form.get("q") ?? "").trim().slice(0, 100);
  if (topicSubjectAllowed(subject)) params.set("subject", subject);
  if (q) params.set("q", q);
  params.set("notice", notice);
  return `/yks27/admin/topics?${params.toString()}${hash}`;
}

function write(form: FormData, success: string, hash: string, mutation: () => void) {
  try {
    mutation();
  } catch {
    redirect(destination(form, "invalid", hash));
  }
  revalidatePath("/yks27", "layout");
  redirect(destination(form, success, hash));
}

export async function assignTopic(form: FormData) {
  const admin = await requireAdmin();
  const topicId = String(form.get("topicId") ?? "");
  const groupId = String(form.get("groupId") ?? "");
  const hash = isUuid(topicId) ? `#konu-${topicId}` : "";
  if (!isUuid(topicId) || !isUuid(groupId)) redirect(destination(form, "invalid", hash));
  if (form.get("confirm") !== "yes") redirect(destination(form, "confirm", hash));
  write(form, "saved", hash, () => assignTopicGroup(getDatabase(), admin.sessionId, topicId, groupId));
}

export async function clearTopicGroup(form: FormData) {
  const admin = await requireAdmin();
  const topicId = String(form.get("topicId") ?? "");
  const hash = isUuid(topicId) ? `#konu-${topicId}` : "";
  if (!isUuid(topicId)) redirect(destination(form, "invalid"));
  if (form.get("confirm") !== "yes") redirect(destination(form, "confirm", hash));
  write(form, "cleared", hash, () => assignTopicGroup(getDatabase(), admin.sessionId, topicId, null));
}

export async function saveTopicAlias(form: FormData) {
  const admin = await requireAdmin();
  const groupId = String(form.get("groupId") ?? "");
  const subjectId = String(form.get("subjectId") ?? "");
  const alias = String(form.get("alias") ?? "").trim();
  const hash = isUuid(groupId) ? `#grup-${groupId}` : "";
  if (!isUuid(groupId) || !topicSubjectAllowed(subjectId) || alias.length < 1 || alias.length > 300) redirect(destination(form, "invalid", hash));
  if (form.get("confirm") !== "yes") redirect(destination(form, "confirm", hash));
  write(form, "alias", hash, () => persistTopicAlias(getDatabase(), admin.sessionId, { aliasId: null, subjectId, groupId, aliasText: alias }));
}

export async function deleteTopicAlias(form: FormData) {
  const admin = await requireAdmin();
  const aliasId = String(form.get("aliasId") ?? "");
  const groupId = String(form.get("groupId") ?? "");
  const hash = isUuid(groupId) ? `#grup-${groupId}` : "";
  if (!isUuid(aliasId)) redirect(destination(form, "invalid", hash));
  if (form.get("confirm") !== "yes") redirect(destination(form, "confirm", hash));
  write(form, "alias-removed", hash, () => removeTopicAlias(getDatabase(), admin.sessionId, aliasId));
}
