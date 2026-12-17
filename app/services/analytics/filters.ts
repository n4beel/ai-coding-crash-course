import { and, eq, gte, lt } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { courses } from "~/db/schema";

// ─── Shared filters for the analytics modules ───
// Every dashboard query joins to `courses` and filters through inScope, so
// no section can leak another instructor's data.

export interface Scope {
  instructorId: number;
  courseId: number | null;
}

// start is null for "all": everything before end.
export interface Window {
  start: string | null;
  end: string;
}

/** previous is null when the range is "all". */
export interface Metric {
  current: number;
  previous: number | null;
}

/** The instructor's courses, narrowed to the course filter. Needs `courses` joined. */
export function inScope(scope: Scope) {
  return and(
    eq(courses.instructorId, scope.instructorId),
    scope.courseId === null ? undefined : eq(courses.id, scope.courseId)
  );
}

/** column in the half-open window [start, end). */
export function inWindow(column: SQLiteColumn, window: Window) {
  return and(
    window.start === null ? undefined : gte(column, window.start),
    lt(column, window.end)
  );
}

/** Runs a windowed count for the current and (unless "all") previous period. */
export function flowMetric(
  query: (scope: Scope, window: Window) => number,
  scope: Scope,
  current: Window,
  previous: Window | null
): Metric {
  return {
    current: query(scope, current),
    previous: previous ? query(scope, previous) : null,
  };
}
