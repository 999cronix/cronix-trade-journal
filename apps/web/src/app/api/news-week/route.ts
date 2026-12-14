import { handler, ok } from "@/server/api";
import { currentNewsWeek } from "@/server/news-weeks";

/** This week's USD high-impact news and week types (NFP, CPI, FOMC, OPEX…). */
export const GET = handler(async () => ok({ week: await currentNewsWeek() }));
