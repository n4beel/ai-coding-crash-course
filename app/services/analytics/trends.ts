import { and, count, eq, gte, lt, min, sql, sum, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { db } from "~/db";
import { courses, enrollments, purchases } from "~/db/schema";
import type { RangeKey, Scope, Window } from "~/services/analyticsService";

// ─── Trend series (internal to the analytics service) ───
// Enrollments (by enrolledAt) and revenue (sum of amountPaid, by createdAt),
// grouped into UTC buckets. Each bucket is named by the date it starts on,
// "YYYY-MM-DD". The SQL groups rows by bucket; the zero-filled bucket list
// is generated here so the chart axis is continuous.

export type Granularity = "day" | "week" | "month";

const GRANULARITY: Record<RangeKey, Granularity> = {
  "7d": "day",
  "30d": "day",
  "90d": "week",
  "12m": "month",
  all: "month",
};

export interface TrendPoint {
  /** The UTC date the bucket starts on, "YYYY-MM-DD". */
  bucket: string;
  enrollments: number;
  /** Cents. */
  revenue: number;
}

/**
 * SQL expression naming the bucket a timestamp column falls into.
 * Weeks are ISO weeks, starting on Monday: step back 6 days, then forward
 * to the next Monday (SQLite's 'weekday 1' stays put on a Monday).
 * Months are calendar months, named by their first day.
 */
function bucketOf(column: SQLiteColumn, granularity: Granularity): SQL<string> {
  switch (granularity) {
    case "day":
      return sql<string>`date(${column})`;
    case "week":
      return sql<string>`date(${column}, '-6 days', 'weekday 1')`;
    case "month":
      return sql<string>`date(${column}, 'start of month')`;
  }
}

/** The same bucket naming as bucketOf, for a JS date. */
function bucketOfDate(date: Date, granularity: Granularity): string {
  const day = new Date(date.toISOString().slice(0, 10) + "T00:00:00.000Z");
  if (granularity === "week") {
    const daysSinceMonday = (day.getUTCDay() + 6) % 7;
    day.setUTCDate(day.getUTCDate() - daysSinceMonday);
  }
  if (granularity === "month") day.setUTCDate(1);
  return day.toISOString().slice(0, 10);
}

function nextBucket(bucket: string, granularity: Granularity): string {
  const next = new Date(`${bucket}T00:00:00.000Z`);
  if (granularity === "month") next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCDate(next.getUTCDate() + (granularity === "week" ? 7 : 1));
  return next.toISOString().slice(0, 10);
}

/** Every bucket from the one containing first to the one containing last. */
function bucketsBetween(
  first: Date,
  last: Date,
  granularity: Granularity
): string[] {
  const lastBucket = bucketOfDate(last, granularity);
  const buckets: string[] = [];
  let bucket = bucketOfDate(first, granularity);
  for (;;) {
    buckets.push(bucket);
    if (bucket >= lastBucket) return buckets;
    bucket = nextBucket(bucket, granularity);
  }
}

function inScope(scope: Scope, column: SQLiteColumn, window: Window) {
  return and(
    eq(courses.instructorId, scope.instructorId),
    scope.courseId === null ? undefined : eq(courses.id, scope.courseId),
    window.start === null ? undefined : gte(column, window.start),
    lt(column, window.end)
  );
}

function enrollmentsByBucket(
  scope: Scope,
  window: Window,
  granularity: Granularity
) {
  const bucket = bucketOf(enrollments.enrolledAt, granularity);
  return db
    .select({ bucket, value: count() })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(inScope(scope, enrollments.enrolledAt, window))
    .groupBy(bucket)
    .all();
}

function revenueByBucket(
  scope: Scope,
  window: Window,
  granularity: Granularity
) {
  const bucket = bucketOf(purchases.createdAt, granularity);
  return db
    .select({ bucket, value: sum(purchases.amountPaid) })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(inScope(scope, purchases.createdAt, window))
    .groupBy(bucket)
    .all();
}

/**
 * The earliest enrollment or purchase in scope, or null if there is none.
 * Stored timestamps are ISO strings, so they compare as text.
 */
function earliestActivity(scope: Scope, window: Window): string | null {
  const enrollment = db
    .select({ at: min(enrollments.enrolledAt) })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(inScope(scope, enrollments.enrolledAt, window))
    .get()?.at;
  const purchase = db
    .select({ at: min(purchases.createdAt) })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(inScope(scope, purchases.createdAt, window))
    .get()?.at;
  const dates = [enrollment, purchase].filter((at) => at != null);
  return dates.length === 0 ? null : dates.sort()[0];
}

function toMap(rows: { bucket: string; value: number | string | null }[]) {
  return new Map(rows.map((row) => [row.bucket, Number(row.value ?? 0)]));
}

export function getTrends(scope: Scope, range: RangeKey, window: Window) {
  const granularity = GRANULARITY[range];
  const end = new Date(window.end);
  // The window is half-open, so its last instant is 1ms before end.
  const last = new Date(end.getTime() - 1);
  // "all" has no start: begin at the earliest activity in scope, or at the
  // last bucket when there is none.
  const first = new Date(
    window.start ?? earliestActivity(scope, window) ?? last.toISOString()
  );

  const enrollmentCounts = toMap(
    enrollmentsByBucket(scope, window, granularity)
  );
  const revenueTotals = toMap(revenueByBucket(scope, window, granularity));

  const points: TrendPoint[] = bucketsBetween(first, last, granularity).map(
    (bucket) => ({
      bucket,
      enrollments: enrollmentCounts.get(bucket) ?? 0,
      revenue: revenueTotals.get(bucket) ?? 0,
    })
  );

  return { granularity, points };
}
