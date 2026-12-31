-- 114 — Atendimento por menu (perguntas, respostas e gatilhos), sem IA.
--
-- chat_flows: um roteiro por canal. `draft` é o que está sendo editado no painel;
--   `published` é o que atende o cliente.
-- chat_flow_sessions: em que ponto do roteiro cada conversa está.
-- chat_flow_events: histórico para o painel (inclusive o que o roteiro não entendeu).
--
-- Só a API (service_role) lê e escreve; o painel passa pela API. Idempotente.

CREATE TABLE IF NOT EXISTS active.chat_flows (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES active.organizations(id) ON DELETE CASCADE,
  channel_id   uuid REFERENCES active.channels(id) ON DELETE SET NULL,
  name         text NOT NULL,
  is_active    boolean NOT NULL DEFAULT false,
  draft        jsonb NOT NULL,
  published    jsonb,
  published_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_flows_org_idx ON active.chat_flows (org_id);
-- Dois roteiros ligados no mesmo canal responderiam em dobro.
CREATE UNIQUE INDEX IF NOT EXISTS chat_flows_um_ligado_por_canal
  ON active.chat_flows (channel_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS active.chat_flow_sessions (
  conversation_id uuid PRIMARY KEY REFERENCES active.conversations(id) ON DELETE CASCADE,
  org_id          uuid NOT NULL REFERENCES active.organizations(id) ON DELETE CASCADE,
  flow_id         uuid NOT NULL REFERENCES active.chat_flows(id) ON DELETE CASCADE,
  state           jsonb NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_flow_sessions_org_idx ON active.chat_flow_sessions (org_id, flow_id);

CREATE TABLE IF NOT EXISTS active.chat_flow_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES active.organizations(id) ON DELETE CASCADE,
  flow_id         uuid NOT NULL REFERENCES active.chat_flows(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES active.conversations(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('start', 'option', 'trigger', 'answer', 'unmatched', 'handoff', 'ai')),
  ref             text,
  text            text,
  resolved        boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_flow_events_idx
  ON active.chat_flow_events (org_id, flow_id, kind, created_at DESC);

DROP TRIGGER IF EXISTS trg_chat_flows_updated_at ON active.chat_flows;
CREATE TRIGGER trg_chat_flows_updated_at BEFORE UPDATE ON active.chat_flows
  FOR EACH ROW EXECUTE FUNCTION active.set_updated_at();

ALTER TABLE active.chat_flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE active.chat_flow_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE active.chat_flow_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON active.chat_flows, active.chat_flow_sessions, active.chat_flow_events FROM anon, authenticated;
GRANT ALL ON active.chat_flows, active.chat_flow_sessions, active.chat_flow_events TO service_role;
