import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import type { InstructorDashboard } from "~/services/analyticsService";
import { formatAmount } from "~/components/instructor-dashboard";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "~/components/ui/chart";

type Trends = InstructorDashboard["trends"];
type Granularity = Trends["granularity"];
type Series = "enrollments" | "revenue";

const chartConfig = {
  enrollments: { label: "Enrollments", color: "var(--chart-1)" },
  revenue: { label: "Revenue", color: "var(--chart-2)" },
} satisfies ChartConfig;

const GRANULARITY_LABEL: Record<Granularity, string> = {
  day: "Per day",
  week: "Per week, starting Monday",
  month: "Per month",
};

// Buckets are UTC dates ("YYYY-MM-DD"); format them in UTC so the label
// matches the bucket and the server and client render the same text.
function formatBucket(bucket: string, granularity: Granularity) {
  return new Date(`${bucket}T00:00:00.000Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    ...(granularity === "month" ? { year: "2-digit" } : { day: "numeric" }),
  });
}

function formatTooltipBucket(bucket: string, granularity: Granularity) {
  const date = new Date(`${bucket}T00:00:00.000Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
    ...(granularity === "month" ? {} : { day: "numeric" }),
  });
  return granularity === "week" ? `Week of ${date}` : date;
}

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

function TrendChart({
  title,
  series,
  trends,
  format,
}: {
  title: string;
  series: Series;
  trends: Trends;
  format: (value: number) => string;
}) {
  const hasData = trends.points.some((point) => point[series] > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {GRANULARITY_LABEL[trends.granularity]}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {hasData ? (
          <ChartContainer config={chartConfig} className="h-64 w-full">
            <BarChart data={trends.points} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="bucket"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={16}
                tickFormatter={(bucket: string) =>
                  formatBucket(bucket, trends.granularity)
                }
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                width={series === "revenue" ? 80 : 40}
                tickFormatter={(value: number) => format(value)}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const bucket = payload?.[0]?.payload?.bucket;
                      return typeof bucket === "string"
                        ? formatTooltipBucket(bucket, trends.granularity)
                        : null;
                    }}
                    formatter={(value) => (
                      <div className="flex w-full justify-between gap-4">
                        <span className="text-muted-foreground">
                          {chartConfig[series].label}
                        </span>
                        <span className="font-mono font-medium tabular-nums text-foreground">
                          {format(Number(value))}
                        </span>
                      </div>
                    )}
                  />
                }
              />
              <Bar
                dataKey={series}
                fill={`var(--color-${series})`}
                radius={4}
              />
            </BarChart>
          </ChartContainer>
        ) : (
          <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
            No data in this period
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function TrendsSection({ trends }: { trends: Trends }) {
  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <TrendChart
        title="Enrollments"
        series="enrollments"
        trends={trends}
        format={formatCount}
      />
      <TrendChart
        title="Revenue"
        series="revenue"
        trends={trends}
        format={formatAmount}
      />
    </div>
  );
}
