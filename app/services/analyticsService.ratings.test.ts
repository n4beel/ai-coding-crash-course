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

const NOW = new Date("2026-06-15T12:00:00.000Z");
const DAY = 86_400_000;

function daysBeforeNow(days: number, extraMs = 0) {
  return new Date(NOW.getTime() - days * DAY + extraMs).toISOString();
}

let studentCount = 0;
function addStudent() {
  studentCount += 1;
  const email = `rater${studentCount}@example.com`;
  return testDb
    .insert(schema.users)
    .values({ name: email, email, role: schema.UserRole.Student })
    .returning()
    .get();
}

/** One rating from a fresh student (ratings are one per user per course). */
function addRating(courseId: number, rating: number, createdAt: string) {
  return testDb
    .insert(schema.courseRatings)
    .values({
      userId: addStudent().id,
      courseId,
      rating,
      createdAt,
      updatedAt: createdAt,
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

function dashboardFor(courseId: number | null, range: string | null) {
  return getInstructorDashboard(base.instructor.id, courseId, range, NOW);
}

describe("getInstructorDashboard ratings", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("all-time average and count", () => {
    it("averages every rating on the instructor's courses", () => {
      addRating(base.course.id, 5, daysBeforeNow(1));
      addRating(base.course.id, 4, daysBeforeNow(2));
      addRating(base.course.id, 3, daysBeforeNow(3));

      const { ratings } = dashboardFor(null, "30d");

      expect(ratings.average).toBe(4);
      expect(ratings.count).toBe(3);
    });

    it("rounds the average to one decimal place", () => {
      addRating(base.course.id, 5, daysBeforeNow(1));
      addRating(base.course.id, 4, daysBeforeNow(1));
      addRating(base.course.id, 4, daysBeforeNow(1));

      expect(dashboardFor(null, "30d").ratings.average).toBe(4.3);
    });

    it("has a null average and zero count when there are no ratings", () => {
      const { ratings } = dashboardFor(null, "30d");

      expect(ratings.average).toBeNull();
      expect(ratings.count).toBe(0);
    });

    it("ignores the range: ratings from long ago still count", () => {
      addRating(base.course.id, 2, "2019-01-01T00:00:00.000Z");
      addRating(base.course.id, 4, daysBeforeNow(400));
      addRating(base.course.id, 3, daysBeforeNow(1));

      const { ratings } = dashboardFor(null, "7d");

      expect(ratings.average).toBe(3);
      expect(ratings.count).toBe(3);
    });
  });

  describe("star distribution", () => {
    it("counts ratings per star, 1 through 5, including empty stars", () => {
      addRating(base.course.id, 5, daysBeforeNow(1));
      addRating(base.course.id, 5, daysBeforeNow(2));
      addRating(base.course.id, 4, daysBeforeNow(3));
      addRating(base.course.id, 1, daysBeforeNow(4));

      expect(dashboardFor(null, "30d").ratings.distribution).toEqual([
        { stars: 1, count: 1 },
        { stars: 2, count: 0 },
        { stars: 3, count: 0 },
        { stars: 4, count: 1 },
        { stars: 5, count: 2 },
      ]);
    });

    it("ignores the range", () => {
      addRating(base.course.id, 2, "2019-01-01T00:00:00.000Z");
      addRating(base.course.id, 3, daysBeforeNow(100));

      const counts = dashboardFor(null, "7d").ratings.distribution.map(
        (d) => d.count
      );

      expect(counts).toEqual([0, 1, 1, 0, 0]);
    });
  });

  describe("new ratings", () => {
    it("counts ratings created in the half-open range [now − length, now)", () => {
      addRating(base.course.id, 5, daysBeforeNow(30)); // range start: in
      addRating(base.course.id, 5, daysBeforeNow(0, -1)); // just before now: in
      addRating(base.course.id, 5, NOW.toISOString()); // now: out
      addRating(base.course.id, 5, daysBeforeNow(30, -1)); // previous period

      expect(dashboardFor(null, "30d").ratings.newRatings.current).toBe(2);
    });

    it("compares against the previous period of the same length", () => {
      addRating(base.course.id, 5, daysBeforeNow(3)); // current
      addRating(base.course.id, 4, daysBeforeNow(14)); // previous start
      addRating(base.course.id, 3, daysBeforeNow(7, -1)); // previous end
      addRating(base.course.id, 2, daysBeforeNow(14, -1)); // before both

      expect(dashboardFor(null, "7d").ratings.newRatings).toEqual({
        current: 1,
        previous: 2,
      });
    });

    it("counts by creation time, so an updated old rating is not new", () => {
      testDb
        .insert(schema.courseRatings)
        .values({
          userId: base.user.id,
          courseId: base.course.id,
          rating: 5,
          createdAt: daysBeforeNow(60),
          updatedAt: daysBeforeNow(1),
        })
        .run();

      expect(dashboardFor(null, "30d").ratings.newRatings.current).toBe(0);
    });

    it("has no comparison for 'all'", () => {
      addRating(base.course.id, 5, "2019-01-01T00:00:00.000Z");
      addRating(base.course.id, 4, daysBeforeNow(1));

      expect(dashboardFor(null, "all").ratings.newRatings).toEqual({
        current: 2,
        previous: null,
      });
    });
  });

  describe("scope", () => {
    it("never includes other instructors' ratings", () => {
      const rival = addInstructor("rival@example.com");
      const rivalCourse = addCourse("rival-course", rival.id);
      addRating(rivalCourse.id, 1, daysBeforeNow(1));
      addRating(rivalCourse.id, 1, daysBeforeNow(1));
      addRating(base.course.id, 5, daysBeforeNow(1));

      const { ratings } = dashboardFor(null, "30d");

      expect(ratings.newRatings.current).toBe(1);
      expect(ratings.average).toBe(5);
      expect(ratings.count).toBe(1);
      expect(ratings.distribution.map((d) => d.count)).toEqual([0, 0, 0, 0, 1]);
    });

    it("narrows every rating figure to the selected course", () => {
      const second = addCourse("second", base.instructor.id);
      addRating(base.course.id, 1, daysBeforeNow(1));
      addRating(second.id, 4, daysBeforeNow(1));
      addRating(second.id, 2, daysBeforeNow(40));

      const { ratings } = dashboardFor(second.id, "30d");

      expect(ratings.newRatings).toEqual({ current: 1, previous: 1 });
      expect(ratings.average).toBe(3);
      expect(ratings.count).toBe(2);
      expect(ratings.distribution.map((d) => d.count)).toEqual([0, 1, 0, 1, 0]);
    });
  });
});
