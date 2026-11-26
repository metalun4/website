import { AYT_SUBJECTS, AYT_TRACK_SECTIONS } from "@/lib/exam-import/types";
import { scopeLabels } from "@/lib/yks-scope";
import type { ExamBreakdown } from "../tyt/data";

function buildBreakdown(track: keyof typeof AYT_TRACK_SECTIONS): ExamBreakdown {
  const sections = AYT_TRACK_SECTIONS[track];
  const subjects = sections.map((id, index) => ({
    key: `section-${id}`,
    label: AYT_SUBJECTS.find(subject => subject.id === id)!.name,
    color: index === 0 ? "var(--chart-primary)" : "var(--chart-secondary)",
    questions: 40,
  }));
  const parts = sections.flatMap(section => AYT_SUBJECTS
    .filter(subject => (subject.parent ?? subject.id) === section && subject.count !== 0)
    .map(subject => ({
      id: subject.id,
      label: subject.name,
      questions: subject.count ?? 0,
      section: `section-${section}`,
    })));
  return { questions: 80, subjects, parts };
}

export const aytBreakdowns = { say: buildBreakdown("SAY"), ea: buildBreakdown("EA") } as const;
export const aytTrackLabels = { say: scopeLabels.say, ea: scopeLabels.ea } as const;
export const aytTracks = ["say", "ea"] as const;
