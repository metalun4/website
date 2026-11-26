"use server";

import { revalidatePath } from "next/cache";
import { saveExamAnnotation, saveTargetNet } from "@/lib/db/coach";
import { getDatabase } from "@/lib/db/connection";
import { requireAdmin } from "@/lib/session";
import { isUuid } from "@/lib/topic-stats";

export type CoachActionState = { error?: string; success?: string };

const formError = "Form doğrulanamadı. Sayfayı yenileyip tekrar dene.";
const examMissing = "Deneme bulunamadı. Sayfayı yenileyip tekrar dene.";
const saveError = "Kayıt kaydedilemedi. Tekrar dene.";
const noteTooLong = "Not en fazla 2000 karakter olabilir.";
const targetPattern = /^\d{1,3}(?:\.\d{1,2})?$/;
const maxNoteLength = 2000;

/** The single value of a field, or null when it is missing or repeated. */
function single(form: FormData, name: string): string | null {
  const values = form.getAll(name);
  return values.length === 1 && typeof values[0] === "string" ? values[0] : null;
}

/** Normalises line endings, drops control characters except newlines, trims and returns null for empty text. */
function normalizeNote(raw: string): string | null {
  const cleaned = raw.replace(/\r\n?/g, "\n").replace(/\p{Cc}/gu, character => character === "\n" ? character : "").trim();
  return cleaned === "" ? null : cleaned;
}

function errorText(error: unknown) {
  if (error instanceof Error && error.message === "ADMIN_REQUIRED") return "Yönetici oturumu sona erdi. Yeniden giriş yapın.";
  if (error instanceof Error && error.message === "EXAM_NOT_FOUND") return examMissing;
  return saveError;
}

async function storeExamNote(form: FormData, examType: "TYT" | "AYT"): Promise<CoachActionState> {
  const admin = await requireAdmin();
  const examId = single(form, "examId");
  if (!examId || !isUuid(examId)) return { error: examMissing };
  const rawNote = single(form, "note");
  if (rawNote === null) return { error: formError };
  const note = normalizeNote(rawNote);
  if (note !== null && Array.from(note).length > maxNoteLength) return { error: noteTooLong };
  const excludeValues = form.getAll("exclude");
  if (excludeValues.length > 1 || excludeValues.some(value => value !== "on")) return { error: formError };
  const exclude = excludeValues.length === 1;
  try {
    saveExamAnnotation(getDatabase(), admin.sessionId, examId.toLowerCase(), { note, exclude }, examType);
  } catch (error) {
    return { error: errorText(error) };
  }
  const base = examType === "AYT" ? "/yks27/ayt" : "/yks27/tyt";
  revalidatePath(`${base}/${examId.toLowerCase()}`);
  revalidatePath(`${base}/dashboard`);
  return { success: note === null && !exclude ? "Deneme notu kaldırıldı." : "Deneme notu kaydedildi." };
}

export async function saveExamNote(_previous: CoachActionState, form: FormData) {
  return storeExamNote(form, "TYT");
}

export async function saveAytExamNote(_previous: CoachActionState, form: FormData) {
  return storeExamNote(form, "AYT");
}

async function storeTarget(form: FormData, ayt: boolean): Promise<CoachActionState> {
  const admin = await requireAdmin();
  const trackValue = ayt ? single(form, "track") : null;
  const track = trackValue === "say" ? "SAY" : trackValue === "ea" ? "EA" : undefined;
  if (ayt && !track) return { error: formError };
  const maximum = ayt ? 80 : 120;
  const targetRange = `Hedef net 0 ile ${maximum} arasında olmalı.`;
  const raw = single(form, "targetNet");
  if (raw === null) return { error: formError };
  const text = raw.trim();
  let target: number | null = null;
  if (text !== "") {
    const normalized = text.replace(",", ".");
    if (!targetPattern.test(normalized)) return { error: targetRange };
    const value = Number(normalized);
    if (!Number.isFinite(value) || value < 0 || value > maximum) return { error: targetRange };
    target = Math.round(value * 100) / 100;
  }
  try {
    saveTargetNet(getDatabase(), admin.sessionId, target, track);
  } catch (error) {
    return { error: errorText(error) };
  }
  revalidatePath(ayt ? "/yks27/ayt/dashboard" : "/yks27/tyt/dashboard");
  return { success: target === null ? "Hedef kaldırıldı." : "Hedef kaydedildi." };
}

export async function saveTarget(_previous: CoachActionState, form: FormData) {
  return storeTarget(form, false);
}

export async function saveAytTarget(_previous: CoachActionState, form: FormData) {
  return storeTarget(form, true);
}
