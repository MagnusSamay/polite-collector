// In-memory conversation feed for the localhost demo page (npm run demo).
// Not used unless POLITE_DEMO_UI=1.

export interface FeedItem {
  id: number;
  who: "gurpreet" | "bittu";
  kind: "user" | "assistant" | "approval" | "whatsapp" | "error";
  text: string;
  interactionId?: string;
  options?: Array<{ id: string; label: string }>;
  settled?: boolean;
  at: string;
}

const feed: FeedItem[] = [];
let seq = 0;

export function demoEnabled(): boolean {
  return process.env.POLITE_DEMO_UI === "1";
}

export function push(item: Omit<FeedItem, "id" | "at">): void {
  feed.push({ ...item, id: ++seq, at: new Date().toISOString() });
  if (feed.length > 500) feed.splice(0, feed.length - 500);
}

export function settle(interactionId: string): void {
  for (const f of feed) if (f.interactionId === interactionId) f.settled = true;
}

export function since(id: number): FeedItem[] {
  return feed.filter((f) => f.id > id);
}

export function snapshotFeed(): FeedItem[] {
  return [...feed];
}

/** Record what a finished delivery produced: reply text and open approval cards. */
export function recordResult(who: FeedItem["who"], r: { reply?: string; status?: string; error?: { message?: string }; interactions?: readonly any[] }) {
  if (r.reply) push({ who, kind: "assistant", text: r.reply });
  if (r.status === "failed") push({ who, kind: "error", text: r.error?.message ?? "Turn failed." });
  for (const i of r.interactions ?? []) {
    if (i.status === "settled") continue;
    push({
      who,
      kind: "approval",
      text: i.request?.prompt ?? "Approve?",
      interactionId: i.interactionId,
      options: (i.request?.options ?? []).map((o: any) => ({ id: o.id, label: o.label ?? o.id })),
    });
  }
}
