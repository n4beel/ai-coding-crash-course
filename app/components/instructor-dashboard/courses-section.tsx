import { Link, useNavigate, useSearchParams } from "react-router";
import { ArrowRight, Star, Users } from "lucide-react";
import type { InstructorDashboard } from "~/services/analyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { CourseStatusBadge } from "~/components/course-status-badge";
import {
  formatAmount,
  formatCount,
} from "~/components/instructor-dashboard/metric-card";

type CourseRow = NonNullable<InstructorDashboard["courseTable"]>[number];
type CourseDetails = NonNullable<InstructorDashboard["courseDetails"]>;

const headerClass =
  "px-4 py-3 text-xs font-medium uppercase tracking-wider text-muted-foreground";

/** The current URL with the course filter set, keeping the range. */
function useCourseHref() {
  const [searchParams] = useSearchParams();
  return (courseId: number) => {
    const next = new URLSearchParams(searchParams);
    next.set("course", String(courseId));
    return `?${next}`;
  };
}

/** Shown for "All courses": one row per course; a row drills into it. */
export function CoursesTableSection({ rows }: { rows: CourseRow[] }) {
  const courseHref = useCourseHref();
  const navigate = useNavigate();

  return (
    <section className="mt-8">
      <h2 className="mb-4 text-lg font-semibold">Courses</h2>
      <Card className="py-0">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className={`${headerClass} text-left`}>Course</th>
                  <th className={`${headerClass} text-left`}>Status</th>
                  <th className={`${headerClass} text-right`}>Students</th>
                  <th className={`${headerClass} text-right`}>Revenue</th>
                  <th className={`${headerClass} text-right`}>Rating</th>
                  <th className={`${headerClass} text-right`}>Comments</th>
                  <th className={`${headerClass} text-right`}>Unanswered</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => navigate(courseHref(row.id))}
                    className="cursor-pointer border-b border-border last:border-0 hover:bg-accent"
                  >
                    <td className="px-4 py-3 font-medium">
                      {/* The link keeps the row reachable by keyboard. */}
                      <Link
                        to={courseHref(row.id)}
                        onClick={(event) => event.stopPropagation()}
                        className="hover:text-primary"
                      >
                        {row.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <CourseStatusBadge status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatCount(row.students)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatAmount(row.revenue)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {row.averageRating === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Star className="size-3 fill-amber-400 text-amber-400" />
                          {row.averageRating.toFixed(1)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatCount(row.comments)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatCount(row.unansweredQuestions)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      <p className="mt-2 text-xs text-muted-foreground">
        Revenue and comments are for the selected range; students and rating
        are all-time.
      </p>
    </section>
  );
}

/** Shown for a single course, in place of the courses table. */
export function CourseDetailsSection({ details }: { details: CourseDetails }) {
  return (
    <section className="mt-8">
      <h2 className="mb-4 text-lg font-semibold">Course details</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Most-commented lessons</CardTitle>
          </CardHeader>
          <CardContent>
            {details.topLessons.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No comments in this period.
              </p>
            ) : (
              <ol className="divide-y">
                {details.topLessons.map((lesson) => (
                  <li key={lesson.lessonId}>
                    <Link
                      to={`/courses/${details.courseSlug}/lessons/${lesson.lessonId}`}
                      className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-accent"
                    >
                      <span className="truncate">{lesson.lessonTitle}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {formatCount(lesson.comments)}{" "}
                        {lesson.comments === 1 ? "comment" : "comments"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card className="gap-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              How students got in
              <span className="ml-1.5 text-xs font-normal">(all-time)</span>
            </CardTitle>
            <Users className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Paid</dt>
                <dd className="font-medium">
                  {formatCount(details.paidStudents)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Free/coupon</dt>
                <dd className="font-medium">
                  {formatCount(details.freeStudents)}
                </dd>
              </div>
            </dl>
            <Link
              to={`/instructor/${details.courseId}/students`}
              className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              View the student roster
              <ArrowRight className="size-3" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
