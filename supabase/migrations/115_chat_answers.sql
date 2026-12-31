-- 115 — Base de conhecimento do atendimento por menu.
--
-- chat_answers: respostas prontas que o robô procura quando a pergunta não é
--   nenhuma opção nem gatilho. Só `published` atende o cliente. `sources` é
--   controle interno: nunca vai para a mensagem. `ignored` = conversa da equipe
--   que alguém já olhou e não quis transformar em resposta.
-- Eventos novos em chat_flow_events: 'answered' (respondeu pela base),
--   'helped' / 'not_helped' (o cliente disse se ajudou) e 'order' (consulta de pedido).
--
-- Só a API (service_role) lê e escreve. Idempotente.

CREATE TABLE IF NOT EXISTS active.chat_answers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES active.organizations(id) ON DELETE CASCADE,
  flow_id     uuid NOT NULL REFERENCES active.chat_flows(id) ON DELETE CASCADE,
  slug        text NOT NULL,
  topic       text NOT NULL DEFAULT '',
  title       text NOT NULL,
  questions   text[] NOT NULL DEFAULT '{}',
  reply       text NOT NULL DEFAULT '',
  image_urls  text[] NOT NULL DEFAULT '{}',
  link        text,
  sources     text[] NOT NULL DEFAULT '{}',
  origin      text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'pesquisa', 'mercado', 'equipe')),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'ignored')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (flow_id, slug)
);
CREATE INDEX IF NOT EXISTS chat_answers_org_idx ON active.chat_answers (org_id, flow_id, status);

DROP TRIGGER IF EXISTS trg_chat_answers_updated_at ON active.chat_answers;
CREATE TRIGGER trg_chat_answers_updated_at BEFORE UPDATE ON active.chat_answers
  FOR EACH ROW EXECUTE FUNCTION active.set_updated_at();

ALTER TABLE active.chat_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON active.chat_answers FROM anon, authenticated;
GRANT ALL ON active.chat_answers TO service_role;

ALTER TABLE active.chat_flow_events DROP CONSTRAINT IF EXISTS chat_flow_events_kind_check;
ALTER TABLE active.chat_flow_events ADD CONSTRAINT chat_flow_events_kind_check CHECK (kind IN (
  'start', 'option', 'trigger', 'answer', 'unmatched', 'handoff', 'ai',
  'answered', 'helped', 'not_helped', 'order'
));
