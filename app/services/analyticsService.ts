import { and, asc, count, eq, gte, lt, sum } from "drizzle-orm";
import { db } from "~/db";
import { courses, purchases } from "~/db/schema";
import { getTrends } from "~/services/analytics/trends";
import { studentMetrics } from "~/services/analytics/students";
import { getRatings } from "~/services/analytics/ratings";
import {
  commentCount,
  recentComments,
  unansweredQuestionCount,
} from "~/services/analytics/discussion";

// ─── Analytics Service ───
// One entry point: the instructor dashboard view model. All dates are UTC;
// a range is the half-open interval [now − length, now), and its previous
// period is the interval of the same length immediately before it.
// Uses positional parameters (project convention).

const DAY_MS = 86_400_000;

const RANGE_DAYS = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
} as const;

const RANGE_KEYS = ["7d", "30d", "90d", "12m", "all"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];
const DEFAULT_RANGE: RangeKey = "30d";

function parseRange(value: string | null): RangeKey {
  return RANGE_KEYS.find((key) => key === value) ?? DEFAULT_RANGE;
}

export class CourseNotFoundError extends Error {
  constructor(courseId: number) {
    super(`Course ${courseId} not found`);
    this.name = "CourseNotFoundError";
  }
}

/** previous is null when the range is "all". */
export interface Metric {
  current: number;
  previous: number | null;
}

export interface Scope {
  instructorId: number;
  courseId: number | null;
}

// start is null for "all": everything before end.
export interface Window {
  start: string | null;
  end: string;
}

function ownedCourses(instructorId: number) {
  return db
    .select({ id: courses.id, title: courses.title, status: courses.status })
    .from(courses)
    .where(eq(courses.instructorId, instructorId))
    .orderBy(asc(courses.title))
    .all();
}

function purchaseTotals(scope: Scope, window: Window) {
  const row = db
    .select({ revenue: sum(purchases.amountPaid), purchases: count() })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(
      and(
        eq(courses.instructorId, scope.instructorId),
        scope.courseId === null ? undefined : eq(courses.id, scope.courseId),
        window.start === null
          ? undefined
          : gte(purchases.createdAt, window.start),
        lt(purchases.createdAt, window.end)
      )
    )
    .get();

  return {
    revenue: Number(row?.revenue ?? 0),
    purchases: row?.purchases ?? 0,
  };
}

function periodWindows(range: RangeKey, now: Date) {
  const end = now.toISOString();
  if (range === "all") {
    return { current: { start: null, end }, previous: null };
  }
  const length = RANGE_DAYS[range] * DAY_MS;
  const start = new Date(now.getTime() - length).toISOString();
  const previousStart = new Date(now.getTime() - 2 * length).toISOString();
  return {
    current: { start, end },
    previous: { start: previousStart, end: start },
  };
}

/**
 * courseId: a course to filter to, or null for all the instructor's courses.
 * rangeParam: the raw range key; anything unrecognised falls back to 30d.
 * Throws CourseNotFoundError if courseId is not one of the instructor's.
 */
export function getInstructorDashboard(
  instructorId: number,
  courseId: number | null,
  rangeParam: string | null,
  now: Date
) {
  const range = parseRange(rangeParam);

  const instructorCourses = ownedCourses(instructorId);
  let selectedCourse: (typeof instructorCourses)[number] | null = null;
  if (courseId !== null) {
    selectedCourse = instructorCourses.find((c) => c.id === courseId) ?? null;
    if (!selectedCourse) throw new CourseNotFoundError(courseId);
  }

  const scope: Scope = { instructorId, courseId };
  const { current, previous } = periodWindows(range, now);
  const currentTotals = purchaseTotals(scope, current);
  const previousTotals = previous ? purchaseTotals(scope, previous) : null;

  const grossRevenue: Metric = {
    current: currentTotals.revenue,
    previous: previousTotals?.revenue ?? null,
  };
  const purchaseCount: Metric = {
    current: currentTotals.purchases,
    previous: previousTotals?.purchases ?? null,
  };

  return {
    range,
    /** False when the instructor owns no courses: show the empty state. */
    hasCourses: instructorCourses.length > 0,
    courses: instructorCourses,
    selectedCourse,
    metrics: { grossRevenue, purchases: purchaseCount },
    trends: getTrends(scope, range, current),
    students: studentMetrics(scope, current, previous),
    ratings: getRatings(scope, current, previous),
    discussion: {
      comments: {
        current: commentCount(scope, current),
        previous: previous ? commentCount(scope, previous) : null,
      } satisfies Metric,
      unansweredQuestions: unansweredQuestionCount(scope),
      recentComments: recentComments(scope),
    },
  };
}

export type InstructorDashboard = ReturnType<typeof getInstructorDashboard>;
