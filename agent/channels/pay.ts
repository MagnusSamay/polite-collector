import { defineChannel, GET } from "eve/channels";

import { payPage } from "../lib/pay-page";

// The page behind a reminder's "Pay now" button. See agent/lib/pay-page.ts.
export default defineChannel({
  routes: [GET("/eve/v1/pay/:token", async (_req, { params }) => payPage(String(params.token ?? "")))],
});
