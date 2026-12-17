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

function addUser(email: string, role = schema.UserRole.Student) {
  return testDb
    .insert(schema.users)
    .values({ name: email, email, role })
    .returning()
    .get();
}

function addCourse(
  title: string,
  instructorId = base.instructor.id,
  status = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug: title.toLowerCase().replace(/\s+/g, "-"),
      description: title,
      salesCopy: title,
      instructorId,
      categoryId: base.category.id,
      status,
    })
    .returning()
    .get();
}

function addLesson(courseId: number, title = "Lesson", position = 1) {
  const mod = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position })
    .returning()
    .get();
  return testDb
    .insert(schema.lessons)
    .values({ moduleId: mod.id, title, position: 1 })
    .returning()
    .get();
}

function addComment(
  userId: number,
  lessonId: number,
  createdAt: string,
  parentId: number | null = null,
  deletedAt: string | null = null
) {
  return testDb
    .insert(schema.comments)
    .values({ userId, lessonId, parentId, body: "Hi", createdAt, deletedAt })
    .returning()
    .get();
}

function enroll(userId: number, courseId: number, enrolledAt = daysBeforeNow(100)) {
  testDb.insert(schema.enrollments).values({ userId, courseId, enrolledAt }).run();
}

function purchase(
  userId: number,
  courseId: number,
  amountPaid: number,
  createdAt: string
) {
  testDb
    .insert(schema.purchases)
    .values({ userId, courseId, amountPaid, createdAt })
    .run();
}

function rate(userId: number, courseId: number, rating: number) {
  testDb.insert(schema.courseRatings).values({ userId, courseId, rating }).run();
}

function dashboard(range = "30d", courseId: number | null = null) {
  return getInstructorDashboard(base.instructor.id, courseId, range, NOW);
}

describe("getInstructorDashboard — courses", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("all-courses table", () => {
    it("has one row per owned course, any status, ordered by title", () => {
      const draft = addCourse("A Draft", base.instructor.id, schema.CourseStatus.Draft);
      const archived = addCourse(
        "B Archived",
        base.instructor.id,
        schema.CourseStatus.Archived
      );

      const rows = dashboard().courseTable!;

      expect(rows.map((r) => [r.id, r.title, r.status])).toEqual([
        [draft.id, "A Draft", "draft"],
        [archived.id, "B Archived", "archived"],
        [base.course.id, "Test Course", "published"],
      ]);
    });

    it("keeps an archived course's revenue", () => {
      const archived = addCourse(
        "Old Course",
        base.instructor.id,
        schema.CourseStatus.Archived
      );
      purchase(base.user.id, archived.id, 4200, daysBeforeNow(10));

      expect(
        dashboard().courseTable!.find((r) => r.id === archived.id)?.revenue
      ).toBe(4200);
    });

    it("excludes other instructors' courses", () => {
      const other = addUser("other@example.com", schema.UserRole.Instructor);
      addCourse("Theirs", other.id);

      expect(dashboard().courseTable!.map((r) => r.title)).toEqual([
        "Test Course",
      ]);
    });

    it("shows each course's students, revenue, rating, comments and unanswered questions", () => {
      const quiet = addCourse("Quiet Course");
      const alice = addUser("alice@example.com");
      const bob = addUser("bob@example.com");
      const lesson = addLesson(base.course.id);

      enroll(alice.id, base.course.id);
      enroll(bob.id, base.course.id);
      purchase(alice.id, base.course.id, 5000, daysBeforeNow(5)); // in range
      purchase(bob.id, base.course.id, 3000, daysBeforeNow(31)); // previous period
      rate(alice.id, base.course.id, 5);
      rate(bob.id, base.course.id, 4);
      const question = addComment(alice.id, lesson.id, daysBeforeNow(2));
      addComment(bob.id, lesson.id, daysBeforeNow(40)); // out of range, unanswered
      addComment(base.instructor.id, lesson.id, daysBeforeNow(1), question.id);
      addComment(bob.id, lesson.id, daysBeforeNow(1), null, daysBeforeNow(0, -1)); // deleted

      const rows = dashboard().courseTable!;

      expect(rows.find((r) => r.id === base.course.id)).toMatchObject({
        students: 2,
        revenue: 5000,
        averageRating: 4.5,
        comments: 2,
        unansweredQuestions: 1,
      });
      expect(rows.find((r) => r.id === quiet.id)).toMatchObject({
        students: 0,
        revenue: 0,
        averageRating: null,
        comments: 0,
        unansweredQuestions: 0,
      });
    });

    it("agrees with the dashboard totals when filtered to each course", () => {
      const second = addCourse("Second Course");
      const alice = addUser("alice@example.com");
      const lessonA = addLesson(base.course.id);
      const lessonB = addLesson(second.id);
      enroll(alice.id, base.course.id);
      enroll(alice.id, second.id);
      enroll(base.user.id, second.id);
      purchase(alice.id, base.course.id, 1000, daysBeforeNow(3));
      purchase(base.user.id, second.id, 2500, daysBeforeNow(4));
      rate(alice.id, second.id, 3);
      addComment(alice.id, lessonA.id, daysBeforeNow(1));
      addComment(alice.id, lessonB.id, daysBeforeNow(2));
      addComment(base.user.id, lessonB.id, daysBeforeNow(3));

      for (const row of dashboard("7d").courseTable!) {
        const filtered = dashboard("7d", row.id);
        expect(row).toMatchObject({
          students: filtered.students.allTime.distinctStudents,
          revenue: filtered.metrics.grossRevenue.current,
          averageRating: filtered.ratings.average,
          comments: filtered.discussion.comments.current,
          unansweredQuestions: filtered.discussion.unansweredQuestions,
        });
      }
    });

    it("is absent when a single course is selected", () => {
      expect(dashboard("30d", base.course.id).courseTable).toBeNull();
    });
  });

  describe("single-course details", () => {
    it("ranks lessons by non-deleted comments in the range, with counts", () => {
      const intro = addLesson(base.course.id, "Intro", 1);
      const hooks = addLesson(base.course.id, "Hooks", 2);
      const quiet = addLesson(base.course.id, "Quiet", 3);
      const u = base.user.id;
      addComment(u, hooks.id, daysBeforeNow(1));
      addComment(u, hooks.id, daysBeforeNow(2));
      addComment(u, hooks.id, daysBeforeNow(30)); // range start: in
      addComment(u, intro.id, daysBeforeNow(3));
      addComment(u, intro.id, daysBeforeNow(30, -1)); // before the range
      addComment(u, intro.id, daysBeforeNow(4), null, daysBeforeNow(1)); // deleted
      addComment(u, quiet.id, daysBeforeNow(60)); // only out of range

      const details = dashboard("30d", base.course.id).courseDetails!;

      expect(details.topLessons).toEqual([
        { lessonId: hooks.id, lessonTitle: "Hooks", comments: 3 },
        { lessonId: intro.id, lessonTitle: "Intro", comments: 1 },
      ]);
    });

    it("leaves out other courses' lessons", () => {
      const other = addCourse("Other Course");
      const mine = addLesson(base.course.id, "Mine");
      const theirs = addLesson(other.id, "Theirs");
      addComment(base.user.id, mine.id, daysBeforeNow(1));
      addComment(base.user.id, theirs.id, daysBeforeNow(1));

      expect(
        dashboard("30d", base.course.id).courseDetails!.topLessons
      ).toEqual([{ lessonId: mine.id, lessonTitle: "Mine", comments: 1 }]);
    });

    it("gives the course's slug, for lesson links, and id, for the roster link", () => {
      expect(dashboard("30d", base.course.id).courseDetails).toMatchObject({
        courseId: base.course.id,
        courseSlug: "test-course",
      });
    });

    it("splits the course's students into paid and free/coupon, all-time", () => {
      const other = addCourse("Other Course");
      const buyer = addUser("buyer@example.com");
      const redeemer = addUser("redeemer@example.com");
      const elsewhere = addUser("elsewhere@example.com");
      enroll(buyer.id, base.course.id);
      purchase(buyer.id, base.course.id, 9000, daysBeforeNow(400)); // team purchase, out of range
      enroll(redeemer.id, base.course.id); // seat from the team purchase: no purchase of their own
      enroll(elsewhere.id, base.course.id);
      enroll(elsewhere.id, other.id);
      purchase(elsewhere.id, other.id, 2000, daysBeforeNow(5)); // paid for a different course

      expect(dashboard("7d", base.course.id).courseDetails).toMatchObject({
        paidStudents: 1,
        freeStudents: 2,
      });
    });

    it("is absent when all courses are selected", () => {
      expect(dashboard().courseDetails).toBeNull();
    });
  });
});
