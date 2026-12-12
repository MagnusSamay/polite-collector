/**
 * Normalise an Indian phone number to E.164 ("+919876543210").
 * Accepts "+91 98765 43210", "919876543210", "09876543210", "9876543210".
 * Returns null when the input is not a plausible number.
 */
export function toE164(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/[^\d]/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return null;
}

/** "+919876543210" -> "919876543210" (WhatsApp wa_id form). */
export function withoutPlus(e164: string): string {
  return e164.replace(/^\+/, "");
}

/** Show only the last 4 digits. */
export function maskPhone(e164: string | null | undefined): string {
  if (!e164) return "(no number)";
  return `${e164.slice(0, 3)}••••••${e164.slice(-4)}`;
}
