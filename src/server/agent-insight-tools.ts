import "server-only";
import { insightAgentTools } from "@/contracts/agent-insight-tools";
import { localDate } from "@/worker/policy";
import { getEveningInsights } from "./evening-insights";
import { getInsight, getInsights, getInsightVersions } from "./repository";
import { assertLocalDate, HttpError } from "./validation";

export function readInsightAgentTool(userId: string, timeZone: string, name: keyof typeof insightAgentTools, input: unknown) {
  switch (name) {
    case "list_insights": {
      const { from, to, ...paging } = insightAgentTools.list_insights.schema.parse(input);
      assertLocalDate(from, timeZone);
      assertLocalDate(to, timeZone);
      if (from > to) throw new HttpError(400, "INVALID_RANGE", "Startdato må være før sluttdato.");
      return getInsights(userId, from, to, paging);
    }
    case "get_insight": {
      const { insightId } = insightAgentTools.get_insight.schema.parse(input);
      return getInsight(userId, insightId);
    }
    case "list_insight_versions": {
      const { insightId, ...paging } = insightAgentTools.list_insight_versions.schema.parse(input);
      return getInsightVersions(userId, insightId, paging);
    }
    case "get_insight_patterns": {
      const { through = localDate(new Date(), timeZone) } = insightAgentTools.get_insight_patterns.schema.parse(input);
      assertLocalDate(through, timeZone);
      return getEveningInsights(userId, through);
    }
  }
}
