"use server";

import { revalidatePath } from "next/cache";
import { getDatabase } from "@/lib/db/connection";
import { clearStudyGroup as clearGroupCompletion, setStudyGroups } from "@/lib/db/topic-study";
import { requireAdmin } from "@/lib/session";
import { isUuid } from "@/lib/topic-stats";
import { isStudyDate, istanbulToday } from "@/lib/topic-study-view";

export type StudyActionState = { error?: string; success?: string; saved?: number; skipped?: number };

const saveError = "Kayıt doğrulanamadı. Sayfayı yenileyerek kaydı kontrol et; oturumun açıksa tekrar dene. Girdiğin tarih ve seçimler bu formda korunuyor.";
const groupMissing = "Konu grubu bulunamadı. Sayfayı yenileyip tekrar seç.";
const subjectGroupsMissing = "Seçilen gruplar bu derste bulunamadı. Sayfayı yenileyip tekrar seç.";

function completionDate(form: FormData): string | null {
  const value = form.get("completedOn");
  return form.getAll("completedOn").length === 1 && isStudyDate(value) && value <= istanbulToday() ? value : null;
}

function groupIds(form: FormData, name: string): string[] | null {
  const values = form.getAll(name);
  if (!values.length || values.some(value => typeof value !== "string" || !isUuid(value))) return null;
  return [...new Set((values as string[]).map(value => value.toLowerCase()))];
}

function save(ids: string[], completedOn: string, overwrite: boolean, sessionId: string, examType: "TYT" | "AYT", subjectId?: string): StudyActionState {
  let result;
  try {
    result = setStudyGroups(getDatabase(), sessionId, { groupIds: ids, completedOn, overwrite, subjectId, examType });
  } catch (error) {
    if (error instanceof Error && (error.message === "GROUP_NOT_FOUND" || error.message === "SUBJECT_MISMATCH")) {
      return { error: subjectId === undefined ? groupMissing : subjectGroupsMissing };
    }
    return { error: saveError };
  }
  revalidatePath("/yks27", "layout");
  return { success: "Kayıt tamamlandı.", saved: result.saved, skipped: result.skipped };
}

export async function saveStudyGroup(_previous: StudyActionState, form: FormData): Promise<StudyActionState> {
  const admin = await requireAdmin();
  const ids = groupIds(form, "groupId");
  if (!ids || ids.length !== 1 || form.getAll("groupId").length !== 1) return { error: "Konu grubu doğrulanamadı. Sayfayı yenileyip tekrar seç." };
  const completedOn = completionDate(form);
  if (!completedOn) return { error: "Bitirdiğin tarihi gün, ay ve yıl olarak gir. Tarih, İstanbul’da bugünden sonra olamaz." };
  return save(ids, completedOn, true, admin.sessionId, form.get("examType") === "AYT" ? "AYT" : "TYT");
}

export async function saveStudyGroups(_previous: StudyActionState, form: FormData): Promise<StudyActionState> {
  const admin = await requireAdmin();
  const ids = groupIds(form, "groupIds");
  if (!ids) return { error: "Bu dersten en az bir konu grubu seç. Geçersiz bir seçim varsa sayfayı yenile." };
  const completedOn = completionDate(form);
  if (!completedOn) return { error: "Bitirdiğin tarihi gün, ay ve yıl olarak gir. Tarih, İstanbul’da bugünden sonra olamaz." };
  const subjectId = form.get("subjectId");
  if (typeof subjectId !== "string" || form.getAll("subjectId").length !== 1) return { error: subjectGroupsMissing };
  return save(ids, completedOn, false, admin.sessionId, form.get("examType") === "AYT" ? "AYT" : "TYT", subjectId);
}

export async function clearStudyGroup(_previous: StudyActionState, form: FormData): Promise<StudyActionState> {
  const admin = await requireAdmin();
  const ids = groupIds(form, "groupId");
  if (!ids || ids.length !== 1 || form.getAll("groupId").length !== 1) return { error: "Konu grubu doğrulanamadı. Sayfayı yenileyip tekrar seç." };
  let cleared;
  try {
    cleared = clearGroupCompletion(getDatabase(), admin.sessionId, ids[0], form.get("examType") === "AYT" ? "AYT" : "TYT").cleared;
  } catch (error) {
    if (error instanceof Error && error.message === "GROUP_NOT_FOUND") return { error: groupMissing };
    return { error: saveError };
  }
  revalidatePath("/yks27", "layout");
  return { success: cleared ? "İşlenme işareti kaldırıldı. İşlenme bilgisi eksik." : "Bu grupta zaten işlenme işareti yok. İşlenme bilgisi eksik." };
}
