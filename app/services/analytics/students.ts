import {
  and,
  count,
  countDistinct,
  eq,
  exists,
  gte,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { db } from "~/db";
import {
  courses,
  enrollments,
  LessonProgressStatus,
  lessonProgress,
  lessons,
  modules,
  purchases,
  videoWatchEvents,
} from "~/db/schema";
import type { Metric, Scope, Window } from "~/services/analyticsService";

// ─── Student metrics for the instructor dashboard ───
// Internal to the analytics service; tested only through
// getInstructorDashboard.

function inScope(scope: Scope) {
  return and(
    eq(courses.instructorId, scope.instructorId),
    scope.courseId === null ? undefined : eq(courses.id, scope.courseId)
  );
}

function countEnrollmentsIn(
  column: typeof enrollments.enrolledAt | typeof enrollments.completedAt,
  scope: Scope,
  window: Window
) {
  const row = db
    .select({ value: count() })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(
        inScope(scope),
        window.start === null ? undefined : gte(column, window.start),
        lt(column, window.end)
      )
    )
    .get();
  return row?.value ?? 0;
}

function newEnrollments(scope: Scope, window: Window) {
  return countEnrollmentsIn(enrollments.enrolledAt, scope, window);
}

function completions(scope: Scope, window: Window) {
  return countEnrollmentsIn(enrollments.completedAt, scope, window);
}

function inWindow(
  column: typeof lessonProgress.completedAt | typeof videoWatchEvents.createdAt,
  window: Window
) {
  return and(
    window.start === null ? undefined : gte(column, window.start),
    lt(column, window.end)
  );
}

// A student is active in a course when they completed one of its lessons, or
// watched one of its videos, in the window. Counted once however many courses,
// lessons or events they were active in.
function activeStudents(scope: Scope, window: Window) {
  const completedLesson = db
    .select({ id: lessonProgress.id })
    .from(lessonProgress)
    .innerJoin(lessons, eq(lessonProgress.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(
      and(
        eq(lessonProgress.userId, enrollments.userId),
        eq(modules.courseId, enrollments.courseId),
        eq(lessonProgress.status, LessonProgressStatus.Completed),
        inWindow(lessonProgress.completedAt, window)
      )
    );

  const watchedVideo = db
    .select({ id: videoWatchEvents.id })
    .from(videoWatchEvents)
    .innerJoin(lessons, eq(videoWatchEvents.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(
      and(
        eq(videoWatchEvents.userId, enrollments.userId),
        eq(modules.courseId, enrollments.courseId),
        inWindow(videoWatchEvents.createdAt, window)
      )
    );

  const row = db
    .select({ value: countDistinct(enrollments.userId) })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(inScope(scope), or(exists(completedLesson), exists(watchedVideo)))
    )
    .get();
  return row?.value ?? 0;
}

// All-time state: ignores the range.
// Paid vs free/coupon partitions the distinct students: a student is paid if
// they bought any in-scope course they are enrolled in, otherwise free/coupon
// (a free course, or a seat redeemed from someone else's team purchase).
function allTimeTotals(scope: Scope) {
  const paidEnrollment = db
    .select({ id: purchases.id })
    .from(purchases)
    .where(
      and(
        eq(purchases.userId, enrollments.userId),
        eq(purchases.courseId, enrollments.courseId)
      )
    );

  const row = db
    .select({
      distinctStudents: countDistinct(enrollments.userId),
      paidStudents: sql<number>`count(distinct case when ${exists(paidEnrollment)} then ${enrollments.userId} end)`,
      // null when there are no enrollments, rather than dividing by zero.
      completionRate: sql<
        number | null
      >`cast(count(${enrollments.completedAt}) as real) / nullif(count(*), 0)`,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(inScope(scope))
    .get();

  const distinctStudents = row?.distinctStudents ?? 0;
  const paidStudents = row?.paidStudents ?? 0;
  return {
    distinctStudents,
    paidStudents,
    freeStudents: distinctStudents - paidStudents,
    /** Completed enrollments / all enrollments, 0–1; null with none. */
    completionRate: row?.completionRate ?? null,
  };
}

function flowMetric(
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

export function studentMetrics(
  scope: Scope,
  current: Window,
  previous: Window | null
) {
  return {
    newEnrollments: flowMetric(newEnrollments, scope, current, previous),
    completions: flowMetric(completions, scope, current, previous),
    activeStudents: flowMetric(activeStudents, scope, current, previous),
    allTime: allTimeTotals(scope),
  };
}
