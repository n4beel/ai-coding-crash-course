import type { Metric } from "~/services/analyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { cn, formatPrice } from "~/lib/utils";

// ─── Building blocks shared by the instructor dashboard's sections ───

/** formatPrice renders 0 as "Free"; revenue should read as an amount. */
export function formatAmount(cents: number) {
  return cents === 0 ? "$0.00" : formatPrice(cents);
}

export function formatCount(value: number) {
  return value.toLocaleString("en-US");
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
