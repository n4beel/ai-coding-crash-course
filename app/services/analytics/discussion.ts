import { and, count, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { marked, type Token } from "marked";
import { db } from "~/db";
import { comments, courses, lessons, modules, users } from "~/db/schema";
import type { Scope, Window } from "~/services/analyticsService";
import { isUnansweredQuestion } from "~/services/commentService";

// ─── Discussion analytics ───
// Lesson comments for the instructor dashboard. Internal to analyticsService:
// tested only through getInstructorDashboard.

function inScope(scope: Scope) {
  return and(
    eq(courses.instructorId, scope.instructorId),
    scope.courseId === null ? undefined : eq(courses.id, scope.courseId)
  );
}

/** Non-deleted comments (questions and replies) created in the window. */
export function commentCount(scope: Scope, window: Window) {
  const row = db
    .select({ count: count() })
    .from(comments)
    .innerJoin(lessons, eq(comments.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(
      and(
        inScope(scope),
        isNull(comments.deletedAt),
        window.start === null
          ? undefined
          : gte(comments.createdAt, window.start),
        lt(comments.createdAt, window.end)
      )
    )
    .get();
  return row?.count ?? 0;
}

/**
 * Questions waiting on the instructor, right now: the Questions queue's own
 * definition, scoped to the course filter. Not limited to the date range.
 */
export function unansweredQuestionCount(scope: Scope) {
  const author = alias(users, "author");
  const row = db
    .select({ count: count() })
    .from(comments)
    .innerJoin(author, eq(comments.userId, author.id))
    .innerJoin(lessons, eq(comments.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(and(inScope(scope), isUnansweredQuestion(author.role)))
    .get();
  return row?.count ?? 0;
}

const RECENT_COMMENTS_LIMIT = 10;
const EXCERPT_LENGTH = 160;

// Comments are untrusted markdown. The feed shows plain text only: raw HTML is
// dropped, links and images keep their text, everything else keeps its words.
function plainText(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === "html") return " ";
      if ("tokens" in token && token.tokens) return plainText(token.tokens);
      if (token.type === "list") return plainText(token.items);
      if ("text" in token && typeof token.text === "string") return token.text;
      return " ";
    })
    .join(" ");
}

function toExcerpt(body: string) {
  const text = plainText(marked.lexer(body))
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
  if (text.length <= EXCERPT_LENGTH) return text;
  return `${text.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…`;
}

/** Newest non-deleted comments (questions and replies), regardless of range. */
export function recentComments(scope: Scope) {
  const rows = db
    .select({
      id: comments.id,
      body: comments.body,
      createdAt: comments.createdAt,
      lessonId: lessons.id,
      lessonTitle: lessons.title,
      courseTitle: courses.title,
      courseSlug: courses.slug,
      authorName: users.name,
      authorAvatarUrl: users.avatarUrl,
    })
    .from(comments)
    .innerJoin(users, eq(comments.userId, users.id))
    .innerJoin(lessons, eq(comments.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(and(inScope(scope), isNull(comments.deletedAt)))
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .limit(RECENT_COMMENTS_LIMIT)
    .all();
  return rows.map(({ body, ...row }) => ({ ...row, excerpt: toExcerpt(body) }));
}
