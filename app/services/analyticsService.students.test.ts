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
import { createTeamPurchase } from "./purchaseService";
import { redeemCoupon } from "./couponService";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const DAY = 86_400_000;

function daysBeforeNow(days: number, extraMs = 0) {
  return new Date(NOW.getTime() - days * DAY + extraMs).toISOString();
}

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

function enroll(
  userId: number,
  courseId: number,
  enrolledAt: string,
  completedAt: string | null = null
) {
  return testDb
    .insert(schema.enrollments)
    .values({ userId, courseId, enrolledAt, completedAt })
    .returning()
    .get();
}

function addLesson(courseId: number) {
  const mod = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
    .returning()
    .get();
  return testDb
    .insert(schema.lessons)
    .values({ moduleId: mod.id, title: "Lesson", position: 1 })
    .returning()
    .get();
}

function completeLesson(userId: number, lessonId: number, completedAt: string) {
  testDb
    .insert(schema.lessonProgress)
    .values({
      userId,
      lessonId,
      status: schema.LessonProgressStatus.Completed,
      completedAt,
    })
    .run();
}

function watchVideo(userId: number, lessonId: number, createdAt: string) {
  testDb
    .insert(schema.videoWatchEvents)
    .values({
      userId,
      lessonId,
      eventType: "play",
      positionSeconds: 0,
      createdAt,
    })
    .run();
}

function addCourse(slug: string, instructorId = base.instructor.id) {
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

function addPurchase(userId: number, courseId: number, createdAt: string) {
  testDb
    .insert(schema.purchases)
    .values({ userId, courseId, amountPaid: 4999, country: "US", createdAt })
    .run();
}

function dashboardFor(range: string, courseId: number | null = null) {
  return getInstructorDashboard(base.instructor.id, courseId, range, NOW);
}

describe("getInstructorDashboard: students", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("new enrollments", () => {
    it("counts enrollments whose enrolled-at falls in the half-open range", () => {
      enroll(addStudent().id, base.course.id, daysBeforeNow(30)); // start: in
      enroll(addStudent().id, base.course.id, daysBeforeNow(0, -1)); // in
      enroll(addStudent().id, base.course.id, NOW.toISOString()); // now: out
      enroll(addStudent().id, base.course.id, daysBeforeNow(30, -1)); // previous
      enroll(addStudent().id, base.course.id, daysBeforeNow(60)); // previous
      enroll(addStudent().id, base.course.id, daysBeforeNow(61)); // before both

      const { students } = dashboardFor("30d");

      expect(students.newEnrollments).toEqual({ current: 2, previous: 2 });
    });
  });

  describe("completions", () => {
    it("counts enrollments whose completed-at falls in the range, not when they enrolled", () => {
      const old = daysBeforeNow(200);
      enroll(addStudent().id, base.course.id, old, daysBeforeNow(30)); // in
      enroll(addStudent().id, base.course.id, old, daysBeforeNow(1)); // in
      enroll(addStudent().id, base.course.id, old, NOW.toISOString()); // out
      enroll(addStudent().id, base.course.id, old, daysBeforeNow(45)); // previous
      enroll(addStudent().id, base.course.id, daysBeforeNow(1)); // not completed

      const { students } = dashboardFor("30d");

      expect(students.completions).toEqual({ current: 2, previous: 1 });
    });
  });

  describe("active students", () => {
    it("counts enrolled students who completed a lesson in the range", () => {
      const lesson = addLesson(base.course.id);
      const enrolledAt = daysBeforeNow(100);
      const current = addStudent();
      enroll(current.id, base.course.id, enrolledAt);
      completeLesson(current.id, lesson.id, daysBeforeNow(30)); // start: in
      const atNow = addStudent();
      enroll(atNow.id, base.course.id, enrolledAt);
      completeLesson(atNow.id, lesson.id, NOW.toISOString()); // now: out
      const earlier = addStudent();
      enroll(earlier.id, base.course.id, enrolledAt);
      completeLesson(earlier.id, lesson.id, daysBeforeNow(30, -1)); // previous

      const { students } = dashboardFor("30d");

      expect(students.activeStudents).toEqual({ current: 1, previous: 1 });
    });

    it("counts enrolled students who watched a video in the range", () => {
      const lesson = addLesson(base.course.id);
      const enrolledAt = daysBeforeNow(100);
      const current = addStudent();
      enroll(current.id, base.course.id, enrolledAt);
      watchVideo(current.id, lesson.id, daysBeforeNow(30)); // start: in
      const atNow = addStudent();
      enroll(atNow.id, base.course.id, enrolledAt);
      watchVideo(atNow.id, lesson.id, NOW.toISOString()); // now: out
      const earlier = addStudent();
      enroll(earlier.id, base.course.id, enrolledAt);
      watchVideo(earlier.id, lesson.id, daysBeforeNow(59)); // previous

      const { students } = dashboardFor("30d");

      expect(students.activeStudents).toEqual({ current: 1, previous: 1 });
    });

    it("counts a student once across activity types, lessons and courses", () => {
      const second = addCourse("second-course");
      const lessonA = addLesson(base.course.id);
      const lessonB = addLesson(second.id);
      const student = addStudent();
      enroll(student.id, base.course.id, daysBeforeNow(100));
      enroll(student.id, second.id, daysBeforeNow(100));
      completeLesson(student.id, lessonA.id, daysBeforeNow(2));
      watchVideo(student.id, lessonA.id, daysBeforeNow(2));
      watchVideo(student.id, lessonA.id, daysBeforeNow(3));
      watchVideo(student.id, lessonB.id, daysBeforeNow(4));

      const { students } = dashboardFor("30d");

      expect(students.activeStudents.current).toBe(1);
    });

    it("ignores unfinished lessons and activity from students not enrolled in the course", () => {
      const lesson = addLesson(base.course.id);
      const inProgress = addStudent();
      enroll(inProgress.id, base.course.id, daysBeforeNow(100));
      testDb
        .insert(schema.lessonProgress)
        .values({
          userId: inProgress.id,
          lessonId: lesson.id,
          status: schema.LessonProgressStatus.InProgress,
          completedAt: daysBeforeNow(2),
        })
        .run();
      const notEnrolled = addStudent();
      completeLesson(notEnrolled.id, lesson.id, daysBeforeNow(2));
      watchVideo(notEnrolled.id, lesson.id, daysBeforeNow(2));

      const { students } = dashboardFor("30d");

      expect(students.activeStudents.current).toBe(0);
    });
  });

  describe("all-time totals", () => {
    it("counts each distinct student once across courses, whatever the range", () => {
      const second = addCourse("second-course");
      const both = addStudent();
      enroll(both.id, base.course.id, daysBeforeNow(400));
      enroll(both.id, second.id, daysBeforeNow(2));
      enroll(addStudent().id, second.id, daysBeforeNow(500));

      const { students } = dashboardFor("7d");

      expect(students.allTime.distinctStudents).toBe(2);
    });

    it("splits students into paid and free/coupon, counting coupon redeemers as free", () => {
      const buyer = addStudent();
      addPurchase(buyer.id, base.course.id, daysBeforeNow(300));
      enroll(buyer.id, base.course.id, daysBeforeNow(300));
      const free = addStudent();
      enroll(free.id, base.course.id, daysBeforeNow(200));
      const teamLead = addStudent(); // buys seats, does not enroll
      const { coupons } = createTeamPurchase(
        teamLead.id,
        base.course.id,
        15000,
        "US",
        2
      );
      for (const coupon of coupons) {
        expect(redeemCoupon(coupon.code, addStudent().id, "US").ok).toBe(true);
      }

      const { allTime } = dashboardFor("7d").students;

      expect(allTime.distinctStudents).toBe(4);
      expect(allTime.paidStudents).toBe(1);
      expect(allTime.freeStudents).toBe(3);
    });

    it("counts a student who paid for one course and joined another free as paid, once", () => {
      const freeCourse = addCourse("free-course");
      const student = addStudent();
      addPurchase(student.id, base.course.id, daysBeforeNow(10));
      enroll(student.id, base.course.id, daysBeforeNow(10));
      enroll(student.id, freeCourse.id, daysBeforeNow(5));

      const all = dashboardFor("30d").students.allTime;
      const freeOnly = dashboardFor("30d", freeCourse.id).students.allTime;

      expect(all).toMatchObject({
        distinctStudents: 1,
        paidStudents: 1,
        freeStudents: 0,
      });
      expect(freeOnly).toMatchObject({
        distinctStudents: 1,
        paidStudents: 0,
        freeStudents: 1,
      });
    });

    it("computes the completion rate from all enrollments, whatever the range", () => {
      const old = daysBeforeNow(400);
      enroll(addStudent().id, base.course.id, old, daysBeforeNow(390));
      enroll(addStudent().id, base.course.id, old);
      enroll(addStudent().id, base.course.id, old);
      enroll(
        addStudent().id,
        base.course.id,
        daysBeforeNow(1),
        daysBeforeNow(0, -1)
      );

      const { allTime } = dashboardFor("7d").students;

      expect(allTime.completionRate).toBe(0.5);
    });

    it("reports zeros and no completion rate when there are no enrollments", () => {
      const { allTime } = dashboardFor("30d").students;

      expect(allTime).toEqual({
        distinctStudents: 0,
        paidStudents: 0,
        freeStudents: 0,
        completionRate: null,
      });
    });
  });

  describe("scope", () => {
    function addActiveCompletedPaidStudent(courseId: number) {
      const lesson = addLesson(courseId);
      const student = addStudent();
      addPurchase(student.id, courseId, daysBeforeNow(5));
      enroll(student.id, courseId, daysBeforeNow(5), daysBeforeNow(2));
      completeLesson(student.id, lesson.id, daysBeforeNow(2));
      watchVideo(student.id, lesson.id, daysBeforeNow(2));
      return student;
    }

    it("never includes other instructors' courses", () => {
      const rival = addInstructor("rival@example.com");
      addActiveCompletedPaidStudent(addCourse("rival-course", rival.id).id);

      const { students } = dashboardFor("30d");

      expect(students).toEqual({
        newEnrollments: { current: 0, previous: 0 },
        completions: { current: 0, previous: 0 },
        activeStudents: { current: 0, previous: 0 },
        allTime: {
          distinctStudents: 0,
          paidStudents: 0,
          freeStudents: 0,
          completionRate: null,
        },
      });
    });

    it("narrows every student metric to the selected course", () => {
      addActiveCompletedPaidStudent(base.course.id);
      const second = addCourse("second-course");
      addActiveCompletedPaidStudent(second.id);
      enroll(addStudent().id, second.id, daysBeforeNow(3));

      const { students } = dashboardFor("30d", base.course.id);

      expect(students).toEqual({
        newEnrollments: { current: 1, previous: 0 },
        completions: { current: 1, previous: 0 },
        activeStudents: { current: 1, previous: 0 },
        allTime: {
          distinctStudents: 1,
          paidStudents: 1,
          freeStudents: 0,
          completionRate: 1,
        },
      });
    });

    it("has no previous-period comparison for all time", () => {
      addActiveCompletedPaidStudent(base.course.id);
      enroll(
        addStudent().id,
        base.course.id,
        daysBeforeNow(900),
        daysBeforeNow(800)
      );

      const { students } = dashboardFor("all");

      expect(students.newEnrollments).toEqual({ current: 2, previous: null });
      expect(students.completions).toEqual({ current: 2, previous: null });
      expect(students.activeStudents).toEqual({ current: 1, previous: null });
    });
  });
});
