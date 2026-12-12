import { defineTool } from "eve/tools";
import { z } from "zod";

import { focusList } from "../lib/insights";

export default defineTool({
  description:
    "This week's focus list: which retailers to chase first, ranked by amount, bill age and broken promises, with a suggested polite action for each.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(20).optional() }),
  async execute({ limit }) {
    return { focus: focusList(limit ?? 5) };
  },
});
