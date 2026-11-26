import { scopeSubjects, trackKey, type YksScope } from "../yks-scope";

// Both clauses contain only catalog constants. User search and exam IDs stay bound parameters.
export function scopeSql(scope: YksScope) {
  const subjectIds = scopeSubjects(scope).map(subject => `'${subject.id}'`).join(", ");
  const exams = scope === "tyt"
    ? "SELECT id, name, exam_date FROM exams WHERE exam_type = 'TYT'"
    : `SELECT e.id, e.name, e.exam_date FROM exams e JOIN ayt_exam_tracks tr ON tr.exam_id = e.id
       WHERE e.exam_type = 'AYT' AND tr.track = '${trackKey(scope)}'`;
  return { subjectIds, exams };
}
