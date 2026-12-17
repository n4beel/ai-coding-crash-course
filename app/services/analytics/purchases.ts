import { and, count, eq, sum } from "drizzle-orm";
import { db } from "~/db";
import { courses, purchases } from "~/db/schema";
import { inScope, inWindow, type Scope, type Window } from "./filters";

// ─── Purchases (internal to the analytics service) ───

/** Gross revenue (cents) and purchase count for purchases made in the window. */
export function purchaseTotals(scope: Scope, window: Window) {
  const row = db
    .select({ revenue: sum(purchases.amountPaid), purchases: count() })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(and(inScope(scope), inWindow(purchases.createdAt, window)))
    .get();

  return {
    revenue: Number(row?.revenue ?? 0),
    purchases: row?.purchases ?? 0,
  };
}
