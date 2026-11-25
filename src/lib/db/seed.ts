import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { normalizeTopic } from "../exam-import/normalize";
import { SUBJECTS } from "../exam-import/types";
import { parseCurriculum } from "../topic-curriculum";

type AliasSeed = { subject_id: string; group: string; alias: string };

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
