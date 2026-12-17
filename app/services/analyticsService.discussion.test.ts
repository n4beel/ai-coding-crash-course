import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
let lesson: { id: number };

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { getInstructorDashboard } from "./analyticsService";
import { getUnansweredQuestions } from "./commentService";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const DAY = 86_400_000;

function daysBeforeNow(days: number, extraMs = 0) {
  return new Date(NOW.getTime() - days * DAY + extraMs).toISOString();
}

function addLesson(courseId: number, title = "Lesson") {
  const mod = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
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
  body = "A comment",
  parentId: number | null = null,
  deletedAt: string | null = null
) {
  return testDb
    .insert(schema.comments)
    .values({ userId, lessonId, parentId, body, createdAt, deletedAt })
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

function dashboard(range = "30d", courseId: number | null = null) {
  return getInstructorDashboard(base.instructor.id, courseId, range, NOW);
}

describe("getInstructorDashboard — discussion", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
    lesson = addLesson(base.course.id);
  });

  describe("comment count", () => {
    it("counts comments created within the half-open range [now − length, now)", () => {
      addComment(base.user.id, lesson.id, daysBeforeNow(30)); // start: in
      addComment(base.user.id, lesson.id, daysBeforeNow(0, -1)); // in
      addComment(base.user.id, lesson.id, NOW.toISOString()); // now: out
      addComment(base.user.id, lesson.id, daysBeforeNow(30, -1)); // previous

      expect(dashboard().discussion.comments.current).toBe(2);
    });

    it("compares against the previous period of the same length", () => {
      addComment(base.user.id, lesson.id, daysBeforeNow(3)); // current
      addComment(base.user.id, lesson.id, daysBeforeNow(10)); // previous
      addComment(base.user.id, lesson.id, daysBeforeNow(13)); // previous
      addComment(base.user.id, lesson.id, daysBeforeNow(14, -1)); // before both

      expect(dashboard("7d").discussion.comments).toEqual({
        current: 1,
        previous: 2,
      });
    });

    it("has no comparison for all time", () => {
      addComment(base.user.id, lesson.id, daysBeforeNow(400));

      expect(dashboard("all").discussion.comments).toEqual({
        current: 1,
        previous: null,
      });
    });

    it("counts replies as well as questions", () => {
      const question = addComment(base.user.id, lesson.id, daysBeforeNow(2));
      addComment(
        base.instructor.id,
        lesson.id,
        daysBeforeNow(1),
        "Reply",
        question.id
      );

      expect(dashboard().discussion.comments.current).toBe(2);
    });

    it("excludes soft-deleted comments", () => {
      addComment(base.user.id, lesson.id, daysBeforeNow(2));
      addComment(
        base.user.id,
        lesson.id,
        daysBeforeNow(2),
        "Gone",
        null,
        daysBeforeNow(1)
      );

      expect(dashboard().discussion.comments.current).toBe(1);
    });

    it("counts only the instructor's own courses", () => {
      const other = addInstructor("other@example.com");
      const theirs = addLesson(addCourse("theirs", other.id).id);
      addComment(base.user.id, lesson.id, daysBeforeNow(2));
      addComment(base.user.id, theirs.id, daysBeforeNow(2));

      expect(dashboard().discussion.comments.current).toBe(1);
    });

    it("follows the course filter", () => {
      const second = addCourse("second", base.instructor.id);
      const secondLesson = addLesson(second.id);
      addComment(base.user.id, lesson.id, daysBeforeNow(2));
      addComment(base.user.id, secondLesson.id, daysBeforeNow(2));
      addComment(base.user.id, secondLesson.id, daysBeforeNow(3));

      expect(dashboard("30d", second.id).discussion.comments.current).toBe(2);
      expect(dashboard("30d", null).discussion.comments.current).toBe(3);
    });
  });

  describe("unanswered questions", () => {
    it("matches the Questions queue for the instructor", () => {
      const admin = testDb
        .insert(schema.users)
        .values({
          name: "Admin",
          email: "admin@example.com",
          role: schema.UserRole.Admin,
        })
        .returning()
        .get();
      const other = addInstructor("other@example.com");
      const theirs = addLesson(addCourse("theirs", other.id).id);
      const t = daysBeforeNow(2);

      addComment(base.user.id, lesson.id, t, "Open"); // queued
      addComment(base.user.id, lesson.id, daysBeforeNow(400), "Old, open"); // queued: no range
      const answered = addComment(base.user.id, lesson.id, t, "Answered");
      addComment(base.instructor.id, lesson.id, t, "Answer", answered.id);
      const byAdmin = addComment(base.user.id, lesson.id, t, "Admin answered");
      addComment(admin.id, lesson.id, t, "Answer", byAdmin.id);
      const studentReply = addComment(base.user.id, lesson.id, t, "Peer only"); // queued
      addComment(base.user.id, lesson.id, t, "Peer", studentReply.id);
      const deletedAnswer = addComment(
        base.user.id,
        lesson.id,
        t,
        "Answer deleted"
      ); // queued
      addComment(
        base.instructor.id,
        lesson.id,
        t,
        "Answer",
        deletedAnswer.id,
        t
      );
      addComment(base.user.id, lesson.id, t, "Deleted", null, t);
      addComment(base.instructor.id, lesson.id, t, "Own question");
      addComment(admin.id, lesson.id, t, "Admin question");
      addComment(base.user.id, theirs.id, t, "Someone else's course");

      const { discussion } = dashboard("7d");

      expect(discussion.unansweredQuestions).toBe(4);
      expect(discussion.unansweredQuestions).toBe(
        getUnansweredQuestions(base.instructor.id).length
      );
    });

    it("follows the course filter", () => {
      const second = addCourse("second", base.instructor.id);
      const secondLesson = addLesson(second.id);
      addComment(base.user.id, lesson.id, daysBeforeNow(2));
      addComment(base.user.id, secondLesson.id, daysBeforeNow(2));
      addComment(base.user.id, secondLesson.id, daysBeforeNow(3));

      expect(dashboard("30d", second.id).discussion.unansweredQuestions).toBe(
        2
      );
      expect(dashboard("30d", null).discussion.unansweredQuestions).toBe(3);
    });
  });

  describe("recent comments", () => {
    it("lists the newest comments first, with lesson, course and author", () => {
      const named = addLesson(base.course.id, "Closures");
      addComment(base.user.id, named.id, daysBeforeNow(3), "Older");
      const newest = addComment(
        base.user.id,
        named.id,
        daysBeforeNow(1),
        "Newest"
      );
      addComment(base.user.id, named.id, daysBeforeNow(2), "Middle");

      const feed = dashboard().discussion.recentComments;

      expect(feed.map((c) => c.excerpt)).toEqual(["Newest", "Middle", "Older"]);
      expect(feed[0]).toEqual({
        id: newest.id,
        excerpt: "Newest",
        createdAt: daysBeforeNow(1),
        lessonId: named.id,
        lessonTitle: "Closures",
        courseTitle: "Test Course",
        courseSlug: "test-course",
        authorName: "Test User",
        authorAvatarUrl: null,
      });
    });

    it("excludes soft-deleted comments", () => {
      addComment(base.user.id, lesson.id, daysBeforeNow(2), "Kept");
      addComment(
        base.user.id,
        lesson.id,
        daysBeforeNow(1),
        "Gone",
        null,
        daysBeforeNow(1)
      );

      const feed = dashboard().discussion.recentComments;

      expect(feed.map((c) => c.excerpt)).toEqual(["Kept"]);
    });

    it("shows at most the 10 newest", () => {
      for (let day = 1; day <= 12; day++) {
        addComment(base.user.id, lesson.id, daysBeforeNow(day), `Day ${day}`);
      }

      const feed = dashboard().discussion.recentComments;

      expect(feed).toHaveLength(10);
      expect(feed[0].excerpt).toBe("Day 1");
      expect(feed[9].excerpt).toBe("Day 10");
    });

    it("is not limited to the date range", () => {
      addComment(base.user.id, lesson.id, daysBeforeNow(400), "Long ago");

      expect(dashboard("7d").discussion.recentComments).toHaveLength(1);
    });

    it("follows the course filter and the instructor's own courses", () => {
      const second = addCourse("second", base.instructor.id);
      const other = addInstructor("other@example.com");
      addComment(base.user.id, lesson.id, daysBeforeNow(1), "First course");
      addComment(
        base.user.id,
        addLesson(second.id).id,
        daysBeforeNow(2),
        "Second course"
      );
      addComment(
        base.user.id,
        addLesson(addCourse("theirs", other.id).id).id,
        daysBeforeNow(3),
        "Not mine"
      );

      const excerpts = (courseId: number | null) =>
        dashboard("30d", courseId).discussion.recentComments.map(
          (c) => c.excerpt
        );

      expect(excerpts(null)).toEqual(["First course", "Second course"]);
      expect(excerpts(second.id)).toEqual(["Second course"]);
    });

    it("turns the markdown body into a plain-text excerpt", () => {
      addComment(
        base.user.id,
        lesson.id,
        daysBeforeNow(1),
        "## Why?\n\nIs **this** a <b>real</b> [bug](https://example.com) in `map`?"
      );

      const [comment] = dashboard().discussion.recentComments;

      expect(comment.excerpt).toBe("Why? Is this a real bug in map?");
    });

    it("truncates a long excerpt", () => {
      addComment(
        base.user.id,
        lesson.id,
        daysBeforeNow(1),
        "word ".repeat(100)
      );

      const [comment] = dashboard().discussion.recentComments;

      expect(comment.excerpt).toHaveLength(160);
      expect(comment.excerpt.endsWith("…")).toBe(true);
    });
  });
});
