import { env } from "./env";
import { updateOutbox, writeOutbox, type Prepared } from "./outbox";
import type { OutboxEntry } from "./types";

export interface DeliveryResult {
  entry: OutboxEntry;
  delivered: boolean; // true only when something actually left the app
  message: string; // plain words for Gurpreet
}

/**
 * Deliver a prepared, guarded, approved message.
 * WHATSAPP_MODE=off writes a "simulated" outbox row and sends nothing.
 */
export async function deliver(p: Prepared): Promise<DeliveryResult> {
  const mode = env.whatsappMode();
  if (mode === "off") {
    const entry = writeOutbox(p, "simulated");
    return {
      entry,
      delivered: false,
      message: `WhatsApp is OFF (demo mode): saved to the outbox as a preview, nothing was sent to ${p.retailer.shop}.`,
    };
  }
  const entry = writeOutbox(p, "queued");
  updateOutbox(entry.id, {
    status: "failed",
    errorCode: "not_connected",
    errorText: "WhatsApp sending is not connected yet (setup Part B). Use WHATSAPP_MODE=off.",
  });
  throw new Error(
    `WHATSAPP_MODE=${mode} but WhatsApp sending is not connected yet (setup Part B). Set WHATSAPP_MODE=off.`,
  );
}
