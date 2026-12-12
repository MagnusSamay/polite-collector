import { defineTool } from "eve/tools";
import { z } from "zod";

import { bittuRoute } from "../lib/insights";
import { requireRole } from "../lib/roles";

export default defineTool({
  description: "Bittu's visit route for today, grouped by area, with what to do at each shop.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    requireRole(ctx, "bittu_route");
    return { route: await bittuRoute() };
  },
});
