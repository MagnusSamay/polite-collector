// Postgres schema. Append new migrations; never edit an applied one.
// Amounts are whole rupees (bigint). Every money row is append-only or
// status-tracked, and every state change writes an audit_log row.

export const MIGRATIONS: string[] = [
  `
CREATE TABLE retailers (
  id text PRIMARY KEY,
  shop text NOT NULL,
  owner text NOT NULL,
  area text NOT NULL,
  tier text NOT NULL CHECK (tier IN ('loyal_slow','standard','at_risk','family','hold')),
  owner_changed boolean NOT NULL DEFAULT false,
  credit_limit bigint CHECK (credit_limit IS NULL OR credit_limit >= 0),
  notes text NOT NULL DEFAULT '',
  last_inbound_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Phone numbers and WhatsApp routing ids are separate identities. A WhatsApp
-- wa_id is NOT assumed to equal the phone number.
CREATE TABLE retailer_identities (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  kind text NOT NULL CHECK (kind IN ('phone','whatsapp')),
  value text NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  verified_by text,
  verified_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX retailer_identities_active_value ON retailer_identities (kind, value) WHERE active;
CREATE UNIQUE INDEX retailer_identities_one_active ON retailer_identities (retailer_id, kind) WHERE active;

-- Consent history; the newest row per retailer is the current state.
CREATE TABLE whatsapp_optins (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  status text NOT NULL CHECK (status IN ('opted_in','opted_out')),
  source text NOT NULL,
  recorded_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invoices (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  date date NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Confirmed money only. A row here exists only after Gurpreet approved it.
CREATE TABLE payments (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  amount bigint NOT NULL CHECK (amount > 0),
  date date NOT NULL,
  method text NOT NULL CHECK (method IN ('cash','upi','bank','cheque')),
  reference text,
  claim_id text UNIQUE,
  confirmed_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payments_reference ON payments (retailer_id, reference) WHERE reference IS NOT NULL;

CREATE TABLE payment_allocations (
  payment_id text NOT NULL REFERENCES payments(id),
  invoice_id text NOT NULL REFERENCES invoices(id),
  amount bigint NOT NULL CHECK (amount > 0),
  PRIMARY KEY (payment_id, invoice_id)
);

-- What a retailer (or Bittu) SAYS was paid. Never changes dues by itself.
CREATE TABLE payment_claims (
  id text PRIMARY KEY,
  retailer_id text REFERENCES retailers(id),
  amount bigint CHECK (amount IS NULL OR amount > 0),
  reference text,
  source text NOT NULL CHECK (source IN ('retailer','salesman','owner')),
  raw_text text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','partially_confirmed','rejected','duplicate')),
  duplicate_of text REFERENCES payment_claims(id),
  confirmed_amount bigint,
  resolved_by text,
  resolved_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE promises (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  amount bigint NOT NULL CHECK (amount > 0),
  due_date date NOT NULL,
  source text NOT NULL CHECK (source IN ('gurpreet','bittu','retailer')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','kept','broken')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE disputes (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  invoice_id text REFERENCES invoices(id),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

-- Changes Bittu or a retailer proposes; only Gurpreet applies them.
CREATE TABLE pending_changes (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  kind text NOT NULL CHECK (kind IN ('phone','optIn','optOut')),
  value jsonb NOT NULL,
  proposed_by text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE visits (
  id text PRIMARY KEY,
  retailer_id text NOT NULL REFERENCES retailers(id),
  met boolean NOT NULL,
  notes text NOT NULL,
  by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per approval-gated tool call, bound to the exact message.
CREATE TABLE approval_requests (
  id text PRIMARY KEY,
  session_id text NOT NULL,
  call_id text NOT NULL,
  tool text NOT NULL,
  retailer_id text REFERENCES retailers(id),
  requested_by text NOT NULL,
  fingerprint text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','used','rejected','expired')),
  decided_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  UNIQUE (session_id, call_id)
);

CREATE TABLE outbox (
  id text PRIMARY KEY,
  idem_key text NOT NULL,
  approval_id text UNIQUE REFERENCES approval_requests(id),
  retailer_id text NOT NULL REFERENCES retailers(id),
  channel text NOT NULL DEFAULT 'whatsapp',
  mode text NOT NULL CHECK (mode IN ('off','sandbox','live')),
  kind text NOT NULL CHECK (kind IN ('template','text')),
  template text,
  language text,
  params jsonb,
  preview text NOT NULL,
  amount bigint,
  fingerprint text NOT NULL,
  to_phone text,
  to_wa_id text,
  status text NOT NULL CHECK (status IN
    ('simulated','queued','sending','sent','delivered','read','failed','unknown','cancelled')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  locked_at timestamptz,
  wa_message_id text UNIQUE,
  error_code text,
  error_text text,
  approved_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_due ON outbox (status, next_attempt_at);
-- The same message can be live only once; a failed/cancelled one may be re-approved.
CREATE UNIQUE INDEX outbox_idem_live ON outbox (idem_key) WHERE status NOT IN ('failed','cancelled');

-- Durable de-duplication for webhook deliveries (Meta retries, concurrency).
CREATE TABLE webhook_events (
  source text NOT NULL,
  event_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, event_id)
);

CREATE TABLE inbound_messages (
  id text PRIMARY KEY,
  wa_message_id text NOT NULL UNIQUE,
  retailer_id text REFERENCES retailers(id),
  from_wa_id text NOT NULL,
  match text NOT NULL CHECK (match IN ('whatsapp_id','verified_phone','unknown')),
  text text NOT NULL,
  has_media boolean NOT NULL DEFAULT false,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  role text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
)
`,
  `
-- Pay links (UPI): the approved button value and the exact upi:// link the
-- pay page opens. The amount in pay_upi is the one Gurpreet approved.
ALTER TABLE outbox ADD COLUMN button_params jsonb;
ALTER TABLE outbox ADD COLUMN pay_token text;
ALTER TABLE outbox ADD COLUMN pay_upi text;
CREATE UNIQUE INDEX outbox_pay_token_live ON outbox (pay_token) WHERE pay_token IS NOT NULL AND status NOT IN ('failed','cancelled')
`,
];
