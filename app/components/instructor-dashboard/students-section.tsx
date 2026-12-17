import { Activity, CheckCircle2, Percent, UserPlus, Users } from "lucide-react";
import type { InstructorDashboard as DashboardModel } from "~/services/analyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { MetricCard, formatCount } from "~/components/instructor-dashboard/metric-card";

type Students = DashboardModel["students"];

function formatRate(rate: number | null) {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

function AllTimeCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="gap-2">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
          <span className="ml-1.5 text-xs font-normal">(all-time)</span>
        </CardTitle>
        {icon}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function StudentsSection({ students }: { students: Students }) {
  const { newEnrollments, completions, activeStudents, allTime } = students;
  const iconClass = "size-4 text-muted-foreground";

  return (
    <section className="mt-8">
      <h2 className="mb-4 text-lg font-semibold">Students</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="New enrollments"
          icon={<UserPlus className={iconClass} />}
          metric={newEnrollments}
          format={formatCount}
        />
        <MetricCard
          title="Completions"
          icon={<CheckCircle2 className={iconClass} />}
          metric={completions}
          format={formatCount}
        />
        <MetricCard
          title="Active students"
          icon={<Activity className={iconClass} />}
          metric={activeStudents}
          format={formatCount}
        />
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AllTimeCard title="Students" icon={<Users className={iconClass} />}>
          <div className="text-2xl font-bold">
            {formatCount(allTime.distinctStudents)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatCount(allTime.paidStudents)} paid ·{" "}
            {formatCount(allTime.freeStudents)} free/coupon
          </p>
        </AllTimeCard>
        <AllTimeCard
          title="Completion rate"
          icon={<Percent className={iconClass} />}
        >
          <div className="text-2xl font-bold">
            {formatRate(allTime.completionRate)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            of all enrollments
          </p>
        </AllTimeCard>
      </div>
    </section>
  );
}
