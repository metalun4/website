import type { TestContext } from "node:test";
import { openDatabase } from "../src/lib/db/connection";
import type { ParsedExam } from "../src/lib/exam-import/types";
import { createAdminFixture, fixtureAdminId } from "./auth-fixtures";
import { goldens } from "./fixtures";

export function setupTopicDatabase(t: TestContext, path = ":memory:") {
  const db = openDatabase(path);
  const previousAdminId = process.env.ADMIN_USER_ID;
  t.after(() => {
    db.close();
    if (previousAdminId === undefined) delete process.env.ADMIN_USER_ID;
    else process.env.ADMIN_USER_ID = previousAdminId;
  });
  process.env.ADMIN_USER_ID = fixtureAdminId;
  return { db, adminSessionId: createAdminFixture(db) };
}

export function topicFixtureReport(): ParsedExam {
  const { exam, questions, subjects, rankings, estimates } = goldens[0];
  return structuredClone({ exam, questions, subjects, rankings, estimates, warnings: [] });
}
