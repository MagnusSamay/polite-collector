// The guided tour for judges: numbered steps they can tap (Telegram reply
// keyboard) or send as a bare number. Used by the Telegram channel and the
// scripted model, so both agree on what "3" means.

export const JUDGE_MENU: ReadonlyArray<{ line: string; what: string; next: string }> = [
  { line: "Is hafte kis pe focus karun?", what: "Monday focus list: who to chase this week, and why", next: "see the polite draft for Arora" },
  { line: "Arora ka draft dikhao", what: "Arora's draft: polite, with a weekly plan", next: "send it, and tap Approve" },
  { line: "Arora ko reminder bhejo", what: "Send it: you get an Approve button first", next: "ask for a strict notice to Gurpreet's cousin" },
  { line: "Send Malhotra a strict notice", what: "Strict notice to Malhotra: watch it refuse (he's family)", next: "Jain says he has paid" },
  { line: "Jain bhej diya 25000", what: "Jain says he paid: a claim isn't a payment", next: "remind Gupta, whose bill is disputed" },
  { line: "Gupta ko reminder bhejo", what: "Remind Gupta: his bill is disputed, so it's blocked", next: "Bittu's route for today" },
  { line: "Bittu ka route", what: "Bittu's route: who the salesman visits today", next: "" },
];

/** Added to a judge's turn context; the scripted model only expands numbers when it sees it. */
export const JUDGE_MARKER = "polite-collector: judge chat with the numbered tour (/menu)";

/**
 * A menu pick in a judge's message: a bare number ("3") or a tapped button
 * ("3. Arora ko reminder bhejo"). Returns the step and the line to act on.
 */
export function menuPick(text: string): { step: number; line: string } | null {
  const t = text.trim();
  const bare = /^(\d{1,2})$/.exec(t);
  const tapped = /^(\d{1,2})[.)]\s+(.+)$/.exec(t);
  const n = Number((bare ?? tapped)?.[1]);
  const item = JUDGE_MENU[n - 1];
  if (!item) return null;
  if (tapped && tapped[2]!.trim() !== item.line) return null; // a real message that starts with a number
  return { step: n, line: item.line };
}

/** One line nudging the judge to the next step of the tour. */
export function nextHint(step: number): string {
  const item = JUDGE_MENU[step - 1];
  if (!item || step >= JUDGE_MENU.length) return "That's the tour. /reset gives you a fresh ledger, /menu shows the steps again.";
  return `Next: send ${step + 1} to ${item.next}.`;
}

/** Telegram reply keyboard: one button per step, label "N. line". */
export function menuKeyboard() {
  return {
    keyboard: JUDGE_MENU.map((m, i) => [{ text: `${i + 1}. ${m.line}` }]),
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: "Send a number, or type your own",
  };
}

export function welcome(cap: number): string {
  const steps = JUDGE_MENU.map((m, i) => `${i + 1} · ${m.what}`).join("\n");
  return `Namaste! You're Gurpreet, a distributor in Ludhiana, with ₹3,79,500 stuck across six shops.

This chat has its own copy of the ledger. Nothing you do reaches a real shop: WhatsApp messages are saved as previews only.

Take the 7-step tour: tap a button below, or just send its number.

${steps}

You can also type your own, like "Sharma ka hisaab".
/menu shows this again · /reset gives a fresh ledger · ${cap} messages a day.`;
}

/**
 * Send a message straight from the Telegram webhook hook, retrying twice.
 * On Vercel a reused idle connection can fail with ECONNRESET; eve's own
 * replies retry, but these hook messages would otherwise just be lost.
 * A retry may rarely repeat a message; for a welcome or notice that's fine.
 */
export async function postWithRetry<M>(post: (m: M) => Promise<unknown>, message: M, delaysMs = [300, 900]): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await post(message);
      return;
    } catch (e) {
      if (attempt >= delaysMs.length) throw e;
      await new Promise((r) => setTimeout(r, delaysMs[attempt]));
    }
  }
}
