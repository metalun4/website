import type { DatabaseSync } from "node:sqlite";
import { normalizeTopic } from "../exam-import/normalize";

export function resolveTopicGroup(db: DatabaseSync, subjectId: string, label: string): string | null {
  const normalized = normalizeTopic(label);
  const matches = db.prepare(`
    SELECT id FROM topic_groups WHERE subject_id = ? AND normalized_name = ?
    UNION
    SELECT group_id FROM topic_aliases WHERE subject_id = ? AND normalized_name = ?
  `).all(subjectId, normalized, subjectId, normalized) as { id: string }[];
  return matches.length === 1 ? matches[0].id : null;
}
