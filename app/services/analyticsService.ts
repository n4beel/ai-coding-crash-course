import { asc, eq } from "drizzle-orm";
import { db } from "~/db";
import { courses } from "~/db/schema";
import {
  flowMetric,
  type Metric,
  type Scope,
} from "~/services/analytics/filters";
import { purchaseTotals } from "~/services/analytics/purchases";
import { courseDetails, courseTable } from "~/services/analytics/courses";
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

export type { Metric } from "~/services/analytics/filters";

function ownedCourses(instructorId: number) {
  return db
    .select({
      id: courses.id,
      title: courses.title,
      slug: courses.slug,
      status: courses.status,
    })
    .from(courses)
    .where(eq(courses.instructorId, instructorId))
    .orderBy(asc(courses.title))
    .all();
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
      comments: flowMetric(commentCount, scope, current, previous),
      unansweredQuestions: unansweredQuestionCount(scope),
      recentComments: recentComments(scope),
    },
    /** One row per owned course; null when a single course is selected. */
    courseTable: selectedCourse
      ? null
      : courseTable(instructorId, instructorCourses, current),
    /** The selected course's details; null when all courses are selected. */
    courseDetails: selectedCourse
      ? courseDetails(instructorId, selectedCourse, current)
      : null,
  };
}

export type InstructorDashboard = ReturnType<typeof getInstructorDashboard>;
