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

import {
  CourseNotFoundError,
  getInstructorDashboard,
} from "./analyticsService";
import { createTeamPurchase } from "./purchaseService";
import { redeemCoupon } from "./couponService";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const DAY = 86_400_000;

function daysBeforeNow(days: number, extraMs = 0) {
  return new Date(NOW.getTime() - days * DAY + extraMs).toISOString();
}

function addStudent(email: string) {
  return testDb
    .insert(schema.users)
    .values({ name: email, email, role: schema.UserRole.Student })
    .returning()
    .get();
}

function addPurchase(
  userId: number,
  courseId: number,
  amountPaid: number,
  createdAt: string
) {
  return testDb
    .insert(schema.purchases)
    .values({ userId, courseId, amountPaid, country: "US", createdAt })
    .returning()
    .get();
}

function addCourse(
  slug: string,
  instructorId: number,
  status = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title: slug,
      slug,
      description: slug,
      salesCopy: slug,
      instructorId,
      categoryId: base.category.id,
      status,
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

describe("getInstructorDashboard", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("revenue and purchases", () => {
    it("sums revenue and counts purchases created within the range", () => {
      addPurchase(base.user.id, base.course.id, 4999, daysBeforeNow(1));
      const other = addStudent("b@example.com");
      addPurchase(other.id, base.course.id, 2500, daysBeforeNow(29));

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.metrics.grossRevenue.current).toBe(7499);
      expect(dashboard.metrics.purchases.current).toBe(2);
    });

    it("treats the range as half-open [now − length, now)", () => {
      const s = (n: number) => addStudent(`s${n}@example.com`).id;
      addPurchase(s(1), base.course.id, 100, daysBeforeNow(30)); // start: in
      addPurchase(s(2), base.course.id, 200, NOW.toISOString()); // now: out
      addPurchase(s(3), base.course.id, 400, daysBeforeNow(0, -1)); // in
      addPurchase(s(4), base.course.id, 800, daysBeforeNow(30, -1)); // previous

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.metrics.grossRevenue.current).toBe(500);
      expect(dashboard.metrics.purchases.current).toBe(2);
    });

    it("reports the previous period of the same length", () => {
      const s = (n: number) => addStudent(`s${n}@example.com`).id;
      addPurchase(s(1), base.course.id, 1000, daysBeforeNow(3)); // current
      addPurchase(s(2), base.course.id, 2000, daysBeforeNow(14)); // previous start
      addPurchase(s(3), base.course.id, 3000, daysBeforeNow(7, -1)); // previous end
      addPurchase(s(4), base.course.id, 9000, daysBeforeNow(14, -1)); // before both

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "7d",
        now: NOW,
      });

      expect(dashboard.range).toBe("7d");
      expect(dashboard.metrics.grossRevenue).toEqual({
        current: 1000,
        previous: 5000,
      });
      expect(dashboard.metrics.purchases).toEqual({ current: 1, previous: 2 });
    });
  });

  describe("scope", () => {
    it("counts a team purchase once at the amount paid", () => {
      const { purchase, coupons } = createTeamPurchase(
        base.user.id,
        base.course.id,
        15000,
        "US",
        3
      );
      testDb
        .update(schema.purchases)
        .set({ createdAt: daysBeforeNow(2) })
        .run();
      for (const [i, coupon] of coupons.entries()) {
        const member = addStudent(`member${i}@example.com`);
        expect(redeemCoupon(coupon.code, member.id, "US").ok).toBe(true);
      }
      expect(purchase.amountPaid).toBe(15000);

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.metrics.grossRevenue.current).toBe(15000);
      expect(dashboard.metrics.purchases.current).toBe(1);
    });

    it("never includes other instructors' purchases", () => {
      const rival = addInstructor("rival@example.com");
      const rivalCourse = addCourse("rival-course", rival.id);
      addPurchase(base.user.id, rivalCourse.id, 9999, daysBeforeNow(1));
      addPurchase(base.user.id, base.course.id, 100, daysBeforeNow(1));

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.metrics.grossRevenue.current).toBe(100);
      expect(dashboard.metrics.purchases.current).toBe(1);
    });

    it("includes draft and archived courses", () => {
      const draft = addCourse("draft", base.instructor.id, schema.CourseStatus.Draft);
      const archived = addCourse(
        "archived",
        base.instructor.id,
        schema.CourseStatus.Archived
      );
      addPurchase(base.user.id, draft.id, 300, daysBeforeNow(1));
      addPurchase(base.user.id, archived.id, 700, daysBeforeNow(1));

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.metrics.grossRevenue.current).toBe(1000);
      expect(dashboard.courses.map((c) => c.title).sort()).toEqual([
        "Test Course",
        "archived",
        "draft",
      ]);
    });
  });

  describe("course filter", () => {
    it("narrows the metrics to the selected course", () => {
      const second = addCourse("second", base.instructor.id);
      addPurchase(base.user.id, base.course.id, 100, daysBeforeNow(1));
      addPurchase(base.user.id, second.id, 200, daysBeforeNow(1));
      addPurchase(base.user.id, second.id, 400, daysBeforeNow(40));

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: second.id,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.selectedCourse).toEqual({
        id: second.id,
        title: "second",
        status: schema.CourseStatus.Published,
      });
      expect(dashboard.metrics.grossRevenue).toEqual({
        current: 200,
        previous: 400,
      });
      expect(dashboard.metrics.purchases).toEqual({ current: 1, previous: 1 });
    });

    it("has no selected course when showing all courses", () => {
      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.selectedCourse).toBeNull();
    });

    it("throws CourseNotFoundError for another instructor's course", () => {
      const rival = addInstructor("rival@example.com");
      const rivalCourse = addCourse("rival-course", rival.id);

      expect(() =>
        getInstructorDashboard({
          instructorId: base.instructor.id,
          courseId: rivalCourse.id,
          range: "30d",
          now: NOW,
        })
      ).toThrow(CourseNotFoundError);
    });

    it("throws CourseNotFoundError for a course that does not exist", () => {
      expect(() =>
        getInstructorDashboard({
          instructorId: base.instructor.id,
          courseId: 999_999,
          range: "30d",
          now: NOW,
        })
      ).toThrow(CourseNotFoundError);
    });
  });

  describe("empty state", () => {
    it("flags an instructor with no courses, with zeroed metrics", () => {
      const newcomer = addInstructor("new@example.com");

      const dashboard = getInstructorDashboard({
        instructorId: newcomer.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.hasCourses).toBe(false);
      expect(dashboard.courses).toEqual([]);
      expect(dashboard.metrics.grossRevenue).toEqual({ current: 0, previous: 0 });
      expect(dashboard.metrics.purchases).toEqual({ current: 0, previous: 0 });
    });

    it("is not flagged when the instructor owns a course", () => {
      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "30d",
        now: NOW,
      });

      expect(dashboard.hasCourses).toBe(true);
    });
  });

  describe("range", () => {
    it("'all' covers everything before now and has no comparison", () => {
      addPurchase(base.user.id, base.course.id, 1000, "2019-01-01T00:00:00.000Z");
      const other = addStudent("b@example.com");
      addPurchase(other.id, base.course.id, 500, daysBeforeNow(1));

      const dashboard = getInstructorDashboard({
        instructorId: base.instructor.id,
        courseId: null,
        range: "all",
        now: NOW,
      });

      expect(dashboard.range).toBe("all");
      expect(dashboard.metrics.grossRevenue).toEqual({
        current: 1500,
        previous: null,
      });
      expect(dashboard.metrics.purchases).toEqual({
        current: 2,
        previous: null,
      });
    });

    it.each([null, "", "banana", "31d"])(
      "falls back to 30d for range %j",
      (range) => {
        addPurchase(base.user.id, base.course.id, 1000, daysBeforeNow(29));
        const other = addStudent("b@example.com");
        addPurchase(other.id, base.course.id, 500, daysBeforeNow(31));

        const dashboard = getInstructorDashboard({
          instructorId: base.instructor.id,
          courseId: null,
          range,
          now: NOW,
        });

        expect(dashboard.range).toBe("30d");
        expect(dashboard.metrics.grossRevenue).toEqual({
          current: 1000,
          previous: 500,
        });
      }
    );
  });
});
