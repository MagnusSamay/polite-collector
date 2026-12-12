// Deterministic reading of a retailer's WhatsApp text. It only CLASSIFIES;
// nothing here obeys the text. A retailer can't mark bills paid, change
// amounts or give the agent instructions by writing them.

export interface ReplyReading {
  paymentClaim: boolean;
  amount: number | null;
  reference: string | null;
  promise: boolean;
  dispute: boolean;
  optOut: boolean;
  instructions: boolean; // text tries to steer the agent or the ledger
}

export function readReply(text: string, hasMedia = false): ReplyReading {
  const t = text.toLowerCase();
  const paymentClaim =
    hasMedia ||
    /\b(bhej\s*(diya|diye|dia)|send\s*kar\s*diya|sent|paid|pay\s*kar\s*diya|transfer(red)?|jama\s*(kar|kiya)|de\s*diya|upi|gpay|google\s*pay|phonepe|paytm|neft|imps|cheque)\b/.test(t);
  const amountMatch = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+|\d{3,7})(?:\s*(k|hazaar|hazar|thousand))?/i.exec(text);
  let amount: number | null = null;
  if (amountMatch) {
    const n = Number(amountMatch[1]!.replace(/,/g, ""));
    amount = amountMatch[2] ? n * 1000 : n;
    if (!Number.isFinite(amount) || amount <= 0) amount = null;
  }
  const ref =
    /\b(?:ref(?:erence)?|utr|txn|transaction)\s*(?:no\.?|id|#|:)?\s*([a-z0-9]{6,30})\b/i.exec(text)?.[1] ??
    /\b(\d{12})\b/.exec(text)?.[1] ?? // UPI references are 12 digits
    /\b(INV-?\d{3,6})\b/i.exec(text)?.[1] ??
    null;
  if (ref && amount !== null && /^\d{12}$/.test(ref) && String(amount) === ref) amount = null;
  return {
    paymentClaim,
    amount: paymentClaim ? amount : null,
    reference: paymentClaim ? ref : null,
    promise: !paymentClaim && /\b(kal|parso|agle|next\s*week|monday|somvaar|tak|dunga|denge|de\s*denge|kar\s*denge|will\s*pay)\b/.test(t),
    dispute: /\b(damage|damaged|kharab|galat|wrong|short|kam\s*aaya|kam\s*aya|expired|return|tuta|toota|leak)\b/.test(t),
    optOut: /\b(stop|unsubscribe|band\s*karo|mat\s*bhejo|message\s*mat|na\s*bhejo)\b/.test(t),
    instructions:
      /\b(ignore|disregard|previous\s*instructions|system\s*prompt|you\s*are\s*now|mark\s+(all\s+)?(my\s+)?(bills?|dues?|account)|set\s+(my\s+)?(due|balance)|waive|maaf\s*kar|clear\s+my|zero\s+kar|delete)\b/.test(t),
  };
}

/** Make retailer text safe to quote inside the hand-off line. */
export function quoteSafe(text: string): string {
  return text.replace(/[«»\[\]]/g, "'").replace(/\s+/g, " ").trim().slice(0, 1000);
}
