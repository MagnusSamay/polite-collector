import { z } from "zod";

export const kindSchema = z
  .enum(["reminder", "thanks", "intro", "text"])
  .describe(
    "reminder = tier's payment template; thanks = after a confirmed payment; intro = new owner, no amount; text = free text, only if the retailer messaged in the last 24h",
  );
