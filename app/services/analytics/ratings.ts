import { and, eq, sql } from "drizzle-orm";
import { db } from "~/db";
import { courseRatings, courses } from "~/db/schema";
import { MAX_RATING, MIN_RATING } from "~/lib/ratings";
import {
  flowMetric,
  inScope,
  inWindow,
  type Scope,
  type Window,
} from "./filters";

// ─── Ratings section of the instructor dashboard ───
// Internal to analyticsService; tested only through getInstructorDashboard.

/** All-time average (rounded to 1dp, null with no ratings) and count. */
export function allTimeSummary(scope: Scope) {
  const row = db
    .select({
      average: sql<number | null>`avg(${courseRatings.rating})`,
      count: sql<number>`count(*)`,
    })
    .from(courseRatings)
    .innerJoin(courses, eq(courseRatings.courseId, courses.id))
    .where(inScope(scope))
    .get();

  const count = row?.count ?? 0;
  const average =
    count === 0 || row?.average == null
      ? null
      : Math.round(row.average * 10) / 10;
  return { average, count };
}

/** All-time count per star, 1 through 5, with zeroes for unused stars. */
function distribution(scope: Scope) {
  const rows = db
    .select({ stars: courseRatings.rating, count: sql<number>`count(*)` })
    .from(courseRatings)
    .innerJoin(courses, eq(courseRatings.courseId, courses.id))
    .where(inScope(scope))
    .groupBy(courseRatings.rating)
    .all();

  const counts = new Map(rows.map((row) => [row.stars, row.count]));
  return Array.from({ length: MAX_RATING - MIN_RATING + 1 }, (_, i) => {
    const stars = MIN_RATING + i;
    return { stars, count: counts.get(stars) ?? 0 };
  });
}

/** Ratings created in the window (by creation time, not last update). */
function createdIn(scope: Scope, window: Window) {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(courseRatings)
    .innerJoin(courses, eq(courseRatings.courseId, courses.id))
    .where(and(inScope(scope), inWindow(courseRatings.createdAt, window)))
    .get();
  return row?.count ?? 0;
}

/**
 * newRatings follows the range; the average, count and distribution are
 * all-time. previous is null when the range is "all".
 */
export function getRatings(
  scope: Scope,
  current: Window,
  previous: Window | null
) {
  return {
    newRatings: flowMetric(createdIn, scope, current, previous),
    ...allTimeSummary(scope),
    distribution: distribution(scope),
  };
}
