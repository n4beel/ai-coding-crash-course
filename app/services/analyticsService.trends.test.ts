import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { getInstructorDashboard } from "./analyticsService";

// A Monday, so day and week boundaries are easy to read.
const NOW = new Date("2026-06-15T12:00:00.000Z");

let studentCount = 0;
function addStudent() {
  studentCount += 1;
  const email = `student${studentCount}@example.com`;
  return testDb
    .insert(schema.users)
    .values({ name: email, email, role: schema.UserRole.Student })
    .returning()
    .get();
}

function addEnrollment(courseId: number, enrolledAt: string) {
  return testDb
    .insert(schema.enrollments)
    .values({ userId: addStudent().id, courseId, enrolledAt })
    .returning()
    .get();
}

function addPurchase(courseId: number, amountPaid: number, createdAt: string) {
  return testDb
    .insert(schema.purchases)
    .values({
      userId: addStudent().id,
      courseId,
      amountPaid,
      country: "US",
      createdAt,
    })
    .returning()
    .get();
}

function trends(range: string, courseId: number | null = null, now = NOW) {
  return getInstructorDashboard(base.instructor.id, courseId, range, now)
    .trends;
}

describe("getInstructorDashboard trends", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("daily buckets", () => {
    it("buckets 7d by UTC day, zero-filling days with no activity", () => {
      addEnrollment(base.course.id, "2026-06-10T00:00:00.000Z");
      addEnrollment(base.course.id, "2026-06-10T23:59:59.999Z");
      addPurchase(base.course.id, 1500, "2026-06-12T08:00:00.000Z");

      const result = trends("7d");

      expect(result.granularity).toBe("day");
      expect(result.points).toEqual([
        { bucket: "2026-06-08", enrollments: 0, revenue: 0 },
        { bucket: "2026-06-09", enrollments: 0, revenue: 0 },
        { bucket: "2026-06-10", enrollments: 2, revenue: 0 },
        { bucket: "2026-06-11", enrollments: 0, revenue: 0 },
        { bucket: "2026-06-12", enrollments: 0, revenue: 1500 },
        { bucket: "2026-06-13", enrollments: 0, revenue: 0 },
        { bucket: "2026-06-14", enrollments: 0, revenue: 0 },
        { bucket: "2026-06-15", enrollments: 0, revenue: 0 },
      ]);
    });

    it("counts only activity inside the half-open range [now − 7d, now)", () => {
      addEnrollment(base.course.id, "2026-06-08T11:59:59.999Z"); // before: out
      addEnrollment(base.course.id, "2026-06-08T12:00:00.000Z"); // start: in
      addEnrollment(base.course.id, "2026-06-15T11:59:59.999Z"); // in
      addEnrollment(base.course.id, "2026-06-15T12:00:00.000Z"); // now: out

      const points = trends("7d").points;

      expect(points[0]).toEqual({
        bucket: "2026-06-08",
        enrollments: 1,
        revenue: 0,
      });
      expect(points.at(-1)).toEqual({
        bucket: "2026-06-15",
        enrollments: 1,
        revenue: 0,
      });
    });

    it("returns a continuous, all-zero 30d series when nothing happened", () => {
      addEnrollment(base.course.id, "2026-05-16T11:59:59.999Z"); // just before

      const points = trends("30d").points;

      expect(points).toHaveLength(31);
      expect(points[0].bucket).toBe("2026-05-16");
      expect(points.at(-1)?.bucket).toBe("2026-06-15");
      expect(points.every((p) => p.enrollments === 0 && p.revenue === 0)).toBe(
        true
      );
    });

    it("ends on the previous day when now is exactly midnight", () => {
      const midnight = new Date("2026-06-15T00:00:00.000Z");

      const buckets = trends("30d", null, midnight).points.map((p) => p.bucket);

      expect(buckets).toHaveLength(30);
      expect(buckets[0]).toBe("2026-05-16");
      expect(buckets.at(-1)).toBe("2026-06-14");
    });
  });

  describe("weekly buckets", () => {
    it("buckets 90d by ISO week, each named by its Monday", () => {
      addEnrollment(base.course.id, "2026-06-14T23:59:59.999Z"); // Sunday
      addEnrollment(base.course.id, "2026-06-15T00:00:00.000Z"); // Monday
      addPurchase(base.course.id, 700, "2026-06-08T00:00:00.000Z"); // Monday
      addPurchase(base.course.id, 300, "2026-06-10T09:00:00.000Z"); // Wednesday

      const result = trends("90d");

      expect(result.granularity).toBe("week");
      expect(result.points.slice(-2)).toEqual([
        { bucket: "2026-06-08", enrollments: 1, revenue: 1000 },
        { bucket: "2026-06-15", enrollments: 1, revenue: 0 },
      ]);
    });

    it("starts at the Monday of the week the range starts in", () => {
      // The range starts on Tuesday 2026-03-17 at 12:00.
      addPurchase(base.course.id, 100, "2026-03-17T11:59:59.999Z"); // out
      addPurchase(base.course.id, 200, "2026-03-17T12:00:00.000Z"); // in

      const points = trends("90d").points;

      expect(points).toHaveLength(14);
      expect(points[0]).toEqual({
        bucket: "2026-03-16",
        enrollments: 0,
        revenue: 200,
      });
      expect(points[1].bucket).toBe("2026-03-23");
    });
  });

  describe("monthly buckets", () => {
    it("buckets 12m by UTC calendar month, named by its first day", () => {
      // The range starts 365 days before now: 2025-06-15 at 12:00.
      addEnrollment(base.course.id, "2025-06-15T11:59:59.999Z"); // out
      addEnrollment(base.course.id, "2025-06-15T12:00:00.000Z"); // in
      addPurchase(base.course.id, 400, "2026-01-31T23:59:59.999Z");
      addPurchase(base.course.id, 900, "2026-02-01T00:00:00.000Z");

      const result = trends("12m");

      expect(result.granularity).toBe("month");
      expect(result.points.map((p) => p.bucket)).toEqual([
        "2025-06-01",
        "2025-07-01",
        "2025-08-01",
        "2025-09-01",
        "2025-10-01",
        "2025-11-01",
        "2025-12-01",
        "2026-01-01",
        "2026-02-01",
        "2026-03-01",
        "2026-04-01",
        "2026-05-01",
        "2026-06-01",
      ]);
      expect(result.points[0].enrollments).toBe(1);
      expect(result.points[7].revenue).toBe(400);
      expect(result.points[8].revenue).toBe(900);
      expect(result.points[1]).toEqual({
        bucket: "2025-07-01",
        enrollments: 0,
        revenue: 0,
      });
    });
  });

  describe("all time", () => {
    it("starts at the month of the earliest enrollment or purchase", () => {
      addPurchase(base.course.id, 2500, "2026-02-20T00:00:00.000Z");
      addEnrollment(base.course.id, "2026-01-31T23:59:59.999Z");
      addEnrollment(base.course.id, "2026-03-05T00:00:00.000Z");

      const result = trends("all");

      expect(result.granularity).toBe("month");
      expect(result.points).toEqual([
        { bucket: "2026-01-01", enrollments: 1, revenue: 0 },
        { bucket: "2026-02-01", enrollments: 0, revenue: 2500 },
        { bucket: "2026-03-01", enrollments: 1, revenue: 0 },
        { bucket: "2026-04-01", enrollments: 0, revenue: 0 },
        { bucket: "2026-05-01", enrollments: 0, revenue: 0 },
        { bucket: "2026-06-01", enrollments: 0, revenue: 0 },
      ]);
    });

    it("starts at a purchase when it is earlier than every enrollment", () => {
      addPurchase(base.course.id, 100, "2025-11-30T10:00:00.000Z");
      addEnrollment(base.course.id, "2026-04-01T00:00:00.000Z");

      const buckets = trends("all").points.map((p) => p.bucket);

      expect(buckets[0]).toBe("2025-11-01");
      expect(buckets).toHaveLength(8);
    });

    it("shows only the current month, zeroed, when there is no activity", () => {
      expect(trends("all").points).toEqual([
        { bucket: "2026-06-01", enrollments: 0, revenue: 0 },
      ]);
    });
  });

  describe("scope", () => {
    function addCourse(slug: string, instructorId: number) {
      return testDb
        .insert(schema.courses)
        .values({
          title: slug,
          slug,
          description: slug,
          salesCopy: slug,
          instructorId,
          categoryId: base.category.id,
          status: schema.CourseStatus.Published,
        })
        .returning()
        .get();
    }

    function addInstructor(email: string) {
      return testDb
        .insert(schema.users)
        .values({ name: email, email, role: schema.UserRole.Instructor })
        .returning()
        .get();
    }

    it("never includes other instructors' activity, nor starts at it", () => {
      const rival = addInstructor("rival@example.com");
      const rivalCourse = addCourse("rival-course", rival.id);
      addEnrollment(rivalCourse.id, "2025-01-10T00:00:00.000Z");
      addPurchase(rivalCourse.id, 9999, "2026-06-01T00:00:00.000Z");
      addEnrollment(base.course.id, "2026-05-10T00:00:00.000Z");
      addPurchase(base.course.id, 100, "2026-06-02T00:00:00.000Z");

      expect(trends("all").points).toEqual([
        { bucket: "2026-05-01", enrollments: 1, revenue: 0 },
        { bucket: "2026-06-01", enrollments: 0, revenue: 100 },
      ]);
    });

    it("follows the course filter, including where all time starts", () => {
      const other = addCourse("other-course", base.instructor.id);
      addEnrollment(other.id, "2026-03-10T00:00:00.000Z");
      addPurchase(other.id, 5000, "2026-06-01T00:00:00.000Z");
      addEnrollment(base.course.id, "2026-05-10T00:00:00.000Z");
      addPurchase(base.course.id, 100, "2026-06-02T00:00:00.000Z");

      expect(trends("all", base.course.id).points).toEqual([
        { bucket: "2026-05-01", enrollments: 1, revenue: 0 },
        { bucket: "2026-06-01", enrollments: 0, revenue: 100 },
      ]);
      expect(trends("all").points[0]).toEqual({
        bucket: "2026-03-01",
        enrollments: 1,
        revenue: 0,
      });
    });
  });
});
