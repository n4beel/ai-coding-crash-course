import { Link } from "react-router";
import { ArrowRight, HelpCircle, MessageSquare } from "lucide-react";
import type { InstructorDashboard } from "~/services/analyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { UserAvatar } from "~/components/user-avatar";
import { formatRelativeTime } from "~/lib/utils";
import { MetricCard, formatCount } from "~/components/instructor-dashboard/metric-card";

type Discussion = InstructorDashboard["discussion"];

function UnansweredCard({ count }: { count: number }) {
  return (
    <Card className="gap-2">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          Unanswered questions
        </CardTitle>
        <HelpCircle className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{formatCount(count)}</div>
        <Link
          to="/instructor/questions"
          className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          Open the Questions queue
          <ArrowRight className="size-3" />
        </Link>
      </CardContent>
    </Card>
  );
}

function RecentComments({
  comments,
}: {
  comments: Discussion["recentComments"];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent comments</CardTitle>
      </CardHeader>
      <CardContent>
        {comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No comments yet.</p>
        ) : (
          <ul className="divide-y">
            {comments.map((comment) => (
              <li key={comment.id}>
                <Link
                  to={`/courses/${comment.courseSlug}/lessons/${comment.lessonId}`}
                  className="-mx-2 flex gap-3 rounded-md px-2 py-3 hover:bg-accent"
                >
                  <UserAvatar
                    name={comment.authorName}
                    avatarUrl={comment.authorAvatarUrl}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                      <span className="font-medium">{comment.authorName}</span>
                      <span className="truncate text-muted-foreground">
                        {comment.courseTitle} / {comment.lessonTitle}
                      </span>
                      <span
                        className="ml-auto text-xs text-muted-foreground"
                        suppressHydrationWarning
                      >
                        {formatRelativeTime(comment.createdAt)}
                      </span>
                    </div>
                    {/* Plain text from the service: never render as HTML. */}
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                      {comment.excerpt}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function DiscussionSection({ discussion }: { discussion: Discussion }) {
  return (
    <section aria-label="Discussion" className="mt-6 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Comments"
          icon={<MessageSquare className="size-4 text-muted-foreground" />}
          metric={discussion.comments}
          format={formatCount}
        />
        <UnansweredCard count={discussion.unansweredQuestions} />
      </div>
      <RecentComments comments={discussion.recentComments} />
    </section>
  );
}
