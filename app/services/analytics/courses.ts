import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import { db } from "~/db";
import {
  comments,
  courses,
  lessons,
  modules,
  type CourseStatus,
} from "~/db/schema";
import { inScope, inWindow, type Scope, type Window } from "./filters";
import { purchaseTotals } from "./purchases";
import { allTimeTotals } from "./students";
import { allTimeSummary } from "./ratings";
import { commentCount, unansweredQuestionCount } from "./discussion";

// ─── Per-course views (internal to the analytics service) ───
// Each figure comes from the same query the dashboard runs when filtered to
// that course, so a row always agrees with the drilled-in totals.

interface OwnedCourse {
  id: number;
  title: string;
  status: CourseStatus;
}

/** One row per owned course, any status; revenue and comments follow the window. */
export function courseTable(
  instructorId: number,
  owned: OwnedCourse[],
  window: Window
) {
  return owned.map((course) => {
    const scope: Scope = { instructorId, courseId: course.id };
    return {
      id: course.id,
      title: course.title,
      status: course.status,
      students: allTimeTotals(scope).distinctStudents,
      revenue: purchaseTotals(scope, window).revenue,
      averageRating: allTimeSummary(scope).average,
      comments: commentCount(scope, window),
      unansweredQuestions: unansweredQuestionCount(scope),
    };
  });
}

const TOP_LESSONS_LIMIT = 5;

/** Lessons with the most non-deleted comments in the window; none without any. */
function topCommentedLessons(scope: Scope, window: Window) {
  const commentTotal = count(comments.id);
  return db
    .select({
      lessonId: lessons.id,
      lessonTitle: lessons.title,
      comments: commentTotal,
    })
    .from(comments)
    .innerJoin(lessons, eq(comments.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(
      and(
        inScope(scope),
        isNull(comments.deletedAt),
        inWindow(comments.createdAt, window)
      )
    )
    .groupBy(lessons.id)
    .orderBy(desc(commentTotal), asc(lessons.id))
    .limit(TOP_LESSONS_LIMIT)
    .all();
}

/** Details for one selected course; topLessons follows the window. */
export function courseDetails(
  instructorId: number,
  course: { id: number; slug: string },
  window: Window
) {
  const scope: Scope = { instructorId, courseId: course.id };
  const { paidStudents, freeStudents } = allTimeTotals(scope);
  return {
    courseId: course.id,
    courseSlug: course.slug,
    topLessons: topCommentedLessons(scope, window),
    /** All-time, as in the Students section. */
    paidStudents,
    freeStudents,
  };
}
