import { Star } from "lucide-react";
import type { InstructorDashboard } from "~/services/analyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { StarRating } from "~/components/star-rating";
import { MetricCard, formatCount } from "~/components/instructor-dashboard/metric-card";

type Ratings = InstructorDashboard["ratings"];

function Distribution({ ratings }: { ratings: Ratings }) {
  // Highest star first, the way review breakdowns are usually read.
  const rows = [...ratings.distribution].reverse();

  return (
    <ul className="space-y-1.5" aria-label="Star distribution">
      {rows.map(({ stars, count }) => {
        const share = ratings.count === 0 ? 0 : count / ratings.count;
        return (
          <li key={stars} className="flex items-center gap-2 text-xs">
            <span className="flex w-8 shrink-0 items-center gap-0.5 text-muted-foreground">
              {stars}
              <Star className="size-3 fill-amber-400 text-amber-400" />
            </span>
            <div
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-label={`${stars} star`}
              aria-valuemin={0}
              aria-valuemax={ratings.count}
              aria-valuenow={count}
            >
              <div
                className="h-full rounded-full bg-amber-400"
                style={{ width: `${share * 100}%` }}
              />
            </div>
            <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground">
              {formatCount(count)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AllTimeRatingCard({ ratings }: { ratings: Ratings }) {
  return (
    <Card className="gap-2 sm:col-span-2">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          Average rating (all-time)
        </CardTitle>
        <Star className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        {ratings.average === null ? (
          <p className="text-sm text-muted-foreground">
            No ratings yet. They will appear here once students rate your
            courses.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
            <div>
              <div className="text-2xl font-bold">
                {ratings.average.toFixed(1)}
                <span className="text-base font-normal text-muted-foreground">
                  {" "}
                  / 5
                </span>
              </div>
              <StarRating
                average={ratings.average}
                count={ratings.count}
                showCount={false}
                className="mt-1"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {formatCount(ratings.count)}{" "}
                {ratings.count === 1 ? "rating" : "ratings"}
              </p>
            </div>
            <Distribution ratings={ratings} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function RatingsSection({ ratings }: { ratings: Ratings }) {
  return (
    <section aria-labelledby="ratings-heading" className="mt-8">
      <h2 id="ratings-heading" className="mb-4 text-lg font-semibold">
        Ratings
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="New ratings"
          icon={<Star className="size-4 text-muted-foreground" />}
          metric={ratings.newRatings}
          format={formatCount}
        />
        <AllTimeRatingCard ratings={ratings} />
      </div>
    </section>
  );
}
