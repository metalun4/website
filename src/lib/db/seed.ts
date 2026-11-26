import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { normalizeTopic } from "../exam-import/normalize";
import { AYT_SUBJECTS, SUBJECTS } from "../exam-import/types";
import { parseCurriculum } from "../topic-curriculum";

type AliasSeed = { subject_id: string; group: string; alias: string };

const aytHeadings = {
  Matematik: "ayt_math",
  Geometri: "ayt_geometry",
  Fizik: "ayt_physics",
  Kimya: "ayt_chemistry",
  Biyoloji: "ayt_biology",
  "Türk Dili ve Edebiyatı": "ayt_literature",
  "Tarih-1": "ayt_history",
  "Coğrafya-1": "ayt_geography",
};

export function seedCurriculum(db: DatabaseSync) {
  const directory = join(process.cwd(), "data");
  const groups = parseCurriculum(readFileSync(join(directory, "tyt-curriculum.md"), "utf8"));
  const aliases = JSON.parse(readFileSync(join(directory, "tyt-topic-aliases.json"), "utf8")) as AliasSeed[];
  if (!groups.length || !Array.isArray(aliases) || !aliases.length) throw new Error("TYT curriculum seed is empty.");

  const insertSubject = db.prepare(`
    INSERT INTO subjects (id, name, exam_type, parent_id, expected_questions, display_order)
    VALUES (?, ?, 'TYT', ?, ?, ?)
  `);
  for (const [index, subject] of SUBJECTS.entries()) {
    const name = subject.id === "tyt_religion" ? "Din Kültürü ve Ahlak Bilgisi" : subject.name;
    insertSubject.run(subject.id, name, subject.parent, subject.count, index + 1);
  }

  const insertGroup = db.prepare(`
    INSERT INTO topic_groups (subject_id, name, normalized_name, display_order)
    VALUES (?, ?, ?, ?) RETURNING id
  `);
  const groupIds = new Map<string, string>();
  for (const group of groups) {
    const row = insertGroup.get(group.subjectId, group.name, normalizeTopic(group.name), group.displayOrder) as { id: string };
    groupIds.set(`${group.subjectId}\u0000${group.name}`, row.id);
  }

  const insertAlias = db.prepare(`
    INSERT INTO topic_aliases (subject_id, group_id, alias, normalized_name) VALUES (?, ?, ?, ?)
  `);
  for (const alias of aliases) {
    const groupId = groupIds.get(`${alias.subject_id}\u0000${alias.group}`);
    if (!groupId) throw new Error(`Alias group is missing from the TYT curriculum: ${alias.subject_id} / ${alias.group}`);
    insertAlias.run(alias.subject_id, groupId, alias.alias, normalizeTopic(alias.alias));
  }
}

export function seedAytCurriculum(db: DatabaseSync) {
  const directory = join(process.cwd(), "data");
  const groups = ["AYT-SAY.md", "AYT-EA.md"].flatMap(file =>
    parseCurriculum(readFileSync(join(directory, file), "utf8"), aytHeadings));
  if (Object.values(aytHeadings).some(subjectId => !groups.some(group => group.subjectId === subjectId))) {
    throw new Error("AYT curriculum seed is missing a subject.");
  }

  const insertSubject = db.prepare(`
    INSERT INTO subjects (id, name, exam_type, parent_id, expected_questions, display_order)
    VALUES (?, ?, 'AYT', ?, ?, ?) ON CONFLICT (id) DO NOTHING
  `);
  for (const [index, subject] of AYT_SUBJECTS.entries()) {
    insertSubject.run(subject.id, subject.name, subject.parent, subject.count, index + 1);
  }

  const insertGroup = db.prepare(`
    INSERT INTO topic_groups (subject_id, name, normalized_name, display_order)
    VALUES (?, ?, ?, ?) ON CONFLICT (subject_id, normalized_name) DO NOTHING
  `);
  for (const group of groups) {
    insertGroup.run(group.subjectId, group.name, normalizeTopic(group.name), group.displayOrder);
  }

  const aliases = JSON.parse(readFileSync(join(directory, "ayt-topic-aliases.json"), "utf8")) as AliasSeed[];
  const findGroup = db.prepare("SELECT id FROM topic_groups WHERE subject_id = ? AND normalized_name = ?");
  const insertAlias = db.prepare(`
    INSERT INTO topic_aliases (subject_id, group_id, alias, normalized_name) VALUES (?, ?, ?, ?)
    ON CONFLICT (subject_id, normalized_name) DO NOTHING
  `);
  for (const { subject_id, group, alias } of aliases) {
    const destination = findGroup.get(subject_id, normalizeTopic(group));
    if (!destination || !Object.values(aytHeadings).some(id => id === subject_id)) {
      throw new Error(`Alias group is missing from the AYT curriculum: ${subject_id} / ${group}`);
    }
    insertAlias.run(subject_id, destination.id, alias, normalizeTopic(alias));
  }
}
