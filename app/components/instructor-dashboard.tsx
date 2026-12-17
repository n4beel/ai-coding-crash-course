import { Link, useNavigation, useSearchParams } from "react-router";
import { BarChart3, DollarSign, Plus, ShoppingCart } from "lucide-react";
import type {
  InstructorDashboard as DashboardModel,
  Metric,
  RangeKey,
} from "~/services/analyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { cn, formatPrice } from "~/lib/utils";
import { TrendsSection } from "~/components/instructor-dashboard/trends-section";
import { StudentsSection } from "~/components/instructor-dashboard/students-section";
import { RatingsSection } from "~/components/instructor-dashboard/ratings-section";
import { DiscussionSection } from "~/components/instructor-dashboard/discussion-section";

// Kept here rather than imported from the service so the client bundle does
// not pull in the service module.
const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "12m", label: "12 months" },
  { key: "all", label: "All time" },
];

const ALL_COURSES = "all";

/** formatPrice renders 0 as "Free"; revenue should read as an amount. */
export function formatAmount(cents: number) {
  return cents === 0 ? "$0.00" : formatPrice(cents);
}

export function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

function Header() {
  return (
    <>
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Dashboard</span>
      </nav>
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Instructor Dashboard</h1>
        <p className="mt-1 text-muted-foreground">
          How your courses are performing
        </p>
      </div>
    </>
  );
}

function Filters({ dashboard }: { dashboard: DashboardModel }) {
  const [searchParams, setSearchParams] = useSearchParams();

  function withParam(name: string, value: string | null) {
    const next = new URLSearchParams(searchParams);
    if (value === null) next.delete(name);
    else next.set(name, value);
    return next;
  }

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <Select
        value={
          dashboard.selectedCourse
            ? String(dashboard.selectedCourse.id)
            : ALL_COURSES
        }
        onValueChange={(value) =>
          setSearchParams(
            withParam("course", value === ALL_COURSES ? null : value)
          )
        }
      >
        <SelectTrigger className="w-64" aria-label="Course">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_COURSES}>All courses</SelectItem>
          {dashboard.courses.map((course) => (
            <SelectItem key={course.id} value={String(course.id)}>
              {course.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div
        role="group"
        aria-label="Date range"
        className="inline-flex rounded-md border p-0.5"
      >
        {RANGE_OPTIONS.map((option) => (
          <Link
            key={option.key}
            to={`?${withParam("range", option.key)}`}
            aria-current={dashboard.range === option.key ? "true" : undefined}
            className={cn(
              "rounded px-3 py-1.5 text-sm font-medium transition-colors",
              dashboard.range === option.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            {option.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function Change({
  metric,
  format,
}: {
  metric: Metric;
  format: (value: number) => string;
}) {
  if (metric.previous === null) return null;

  const delta = metric.current - metric.previous;
  let percent = "";
  if (metric.previous > 0) {
    percent = ` (${delta >= 0 ? "+" : ""}${Math.round((delta / metric.previous) * 100)}%)`;
  }

  return (
    <p className="mt-1 text-xs text-muted-foreground">
      <span
        className={cn(
          delta > 0 && "text-green-600",
          delta < 0 && "text-red-600"
        )}
      >
        {delta >= 0 ? "+" : "−"}
        {format(Math.abs(delta))}
        {percent}
      </span>{" "}
      vs {format(metric.previous)} previous period
    </p>
  );
}

export function MetricCard({
  title,
  icon,
  metric,
  format,
}: {
  title: string;
  icon: React.ReactNode;
  metric: Metric;
  format: (value: number) => string;
}) {
  return (
    <Card className="gap-2">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        {icon}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{format(metric.current)}</div>
        <Change metric={metric} format={format} />
      </CardContent>
    </Card>
  );
}

function MetricsSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 2 }).map((_, i) => (
        <Card key={i} className="gap-2">
          <CardHeader>
            <Skeleton className="h-4 w-24" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-8 w-28" />
            <Skeleton className="mt-2 h-3 w-40" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function InstructorDashboardSkeleton() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Skeleton className="mb-6 h-4 w-32" />
      <div className="mb-6">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-2 h-5 w-56" />
      </div>
      <div className="mb-6 flex flex-wrap gap-3">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-9 w-96" />
      </div>
      <MetricsSkeleton />
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <BarChart3 className="mb-4 size-12 text-muted-foreground/50" />
      <h2 className="text-lg font-medium">No courses yet</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Your analytics will appear here once you have a course.
      </p>
      <Link to="/instructor/new" className="mt-4">
        <Button>
          <Plus className="mr-2 size-4" />
          Create your first course
        </Button>
      </Link>
    </div>
  );
}

export function InstructorDashboard({
  dashboard,
}: {
  dashboard: DashboardModel;
}) {
  const navigation = useNavigation();
  // A filter change re-runs this route's loader; show the skeleton meanwhile.
  const isReloading =
    navigation.state === "loading" &&
    navigation.location.pathname === "/dashboard";

  if (!dashboard.hasCourses) {
    return (
      <div className="mx-auto max-w-7xl p-6 lg:p-8">
        <Header />
        <EmptyState />
      </div>
    );
  }

  const { grossRevenue, purchases } = dashboard.metrics;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Header />
      <Filters dashboard={dashboard} />
      {isReloading ? (
        <MetricsSkeleton />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            title="Gross revenue"
            icon={<DollarSign className="size-4 text-muted-foreground" />}
            metric={grossRevenue}
            format={formatAmount}
          />
          <MetricCard
            title="Purchases"
            icon={<ShoppingCart className="size-4 text-muted-foreground" />}
            metric={purchases}
            format={formatCount}
          />
        </div>
      )}
      <TrendsSection trends={dashboard.trends} />
      {!isReloading && <StudentsSection students={dashboard.students} />}
      {!isReloading && <RatingsSection ratings={dashboard.ratings} />}
      {!isReloading && <DiscussionSection discussion={dashboard.discussion} />}
    </div>
  );
}
