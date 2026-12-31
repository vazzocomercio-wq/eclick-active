import type { FlowConfig, FlowOption, FlowStep, FlowTrigger } from './flow-engine';

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown, max = 4000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const id = (v: unknown): string | null => str(v, 80) || null;
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const words = (v: unknown): string[] => list(v, 80).map((x) => str(x, 120).trim()).filter(Boolean);
const num = (v: unknown, min: number, max: number, def: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], def: T): T =>
  allowed.includes(v as T) ? (v as T) : def;

function actions(v: unknown): FlowStep['actions'] {
  const out: NonNullable<FlowStep['actions']> = [];
  for (const raw of list(v, 10)) {
    const a = obj(raw);
    if (a.type === 'create_deal') out.push({ type: a.type, pipeline_id: str(a.pipeline_id, 80), stage_id: str(a.stage_id, 80) });
    else if (a.type === 'add_tag') out.push({ type: a.type, tag: str(a.tag, 60) });
    else if (a.type === 'notify_team') out.push({ type: a.type, message: str(a.message, 300) });
    else if (a.type === 'handoff') out.push({ type: a.type });
  }
  return out;
}

/** O que vem do navegador vira um roteiro com todos os campos no lugar. */
export function normalizeConfig(input: unknown): FlowConfig {
  const c = obj(input);
  const fallback = obj(c.fallback);
  const handoff = obj(c.handoff);
  const ai = obj(c.ai);
  const knowledge = obj(c.knowledge);
  const products = obj(c.products);
  const storeUrl = str(products.store_url, 200).trim().replace(/\/+$/, '');
  return {
    greeting: str(c.greeting),
    start_step: str(c.start_step, 80),
    steps: list(c.steps, 200).map((raw): FlowStep => {
      const s = obj(raw);
      const kind = oneOf(s.kind, ['menu', 'question', 'message'] as const, 'message');
      const base = { id: str(s.id, 80), name: str(s.name, 80), kind, text: str(s.text), actions: actions(s.actions) };
      if (kind === 'menu')
        return {
          ...base,
          options: list(s.options, 20).map((o): FlowOption => {
            const x = obj(o);
            return { label: str(x.label, 120), keywords: words(x.keywords), next: id(x.next) };
          }),
        };
      if (kind === 'message') return { ...base, next: id(s.next) };
      return {
        ...base,
        next: id(s.next),
        save_as: str(s.save_as, 40).replace(/[^\w]/g, '_') || str(s.id, 40).replace(/[^\w]/g, '_'),
        validation: oneOf(s.validation, ['any', 'number', 'email'] as const, 'any'),
        invalid_text: str(s.invalid_text),
        lookup: s.lookup === 'order' ? 'order' : null,
      };
    }),
    triggers: list(c.triggers, 200).map((raw): FlowTrigger => {
      const t = obj(raw);
      return {
        id: str(t.id, 80),
        name: str(t.name, 80),
        phrases: words(t.phrases),
        match: oneOf(t.match, ['contains', 'exact'] as const, 'contains'),
        reply: str(t.reply),
        interrupt: t.interrupt === true,
        then: oneOf(t.then, ['resume', 'goto', 'wait'] as const, 'wait'),
        next: id(t.next),
        actions: actions(t.actions),
      };
    }),
    fallback: { text: str(fallback.text), max_misses: num(fallback.max_misses, 1, 10, 2) },
    media_text: str(c.media_text),
    handoff: {
      keywords: words(handoff.keywords),
      text: str(handoff.text),
      off_hours_text: str(handoff.off_hours_text),
      pause_hours: num(handoff.pause_hours, 1, 168, 12),
    },
    reset_hours: num(c.reset_hours, 1, 720, 24),
    delay_seconds: num(c.delay_seconds, 0, 30, 4),
    knowledge: {
      enabled: knowledge.enabled === true,
      check_text: str(knowledge.check_text, 300) || 'Isso ajudou? *1* Sim  *2* Não, quero falar com a equipe',
    },
    products: {
      enabled: products.enabled === true,
      show_price: products.show_price === true,
      store_url: /^https:\/\/[^\s]+$/.test(storeUrl) ? storeUrl : '',
    },
    ai: {
      enabled: ai.enabled === true,
      instructions: str(ai.instructions, 8000),
      forbidden_words: words(ai.forbidden_words),
    },
  };
}

/** Ponto de partida de um roteiro novo. */
export const starterConfig = (): FlowConfig =>
  normalizeConfig({
    greeting: 'Olá, {{nome}}! Que bom falar com você.',
    start_step: 'inicio',
    steps: [
      {
        id: 'inicio',
        name: 'Menu principal',
        kind: 'menu',
        text: 'Como posso ajudar? Responda com o número:',
        options: [
          { label: 'Quero comprar', keywords: ['comprar', 'orçamento'], next: 'interesse' },
          { label: 'Já comprei e preciso de ajuda', keywords: ['problema', 'defeito', 'ajuda'], next: 'suporte' },
          { label: 'Falar com a equipe', keywords: [], next: 'equipe' },
        ],
      },
      { id: 'interesse', name: 'O que procura', kind: 'question', text: 'O que você está procurando?', save_as: 'interesse', next: 'equipe' },
      { id: 'suporte', name: 'O que houve', kind: 'question', text: 'Conte o que aconteceu. Se puder, mande uma foto.', save_as: 'problema', next: 'equipe' },
      { id: 'equipe', name: 'Passar para a equipe', kind: 'message', text: 'Obrigado!', actions: [{ type: 'handoff' }], next: null },
    ],
    triggers: [],
    fallback: { text: 'Não entendi. Pode responder com o número de uma das opções?', max_misses: 2 },
    media_text: 'Recebi seu arquivo! Me conta por escrito como posso ajudar?',
    handoff: {
      keywords: ['atendente', 'falar com alguém', 'falar com uma pessoa'],
      text: 'Vou chamar alguém da equipe. Pode deixar sua mensagem por aqui.',
      off_hours_text: 'Nossa equipe não está atendendo agora. Deixe sua mensagem que respondemos assim que voltarmos.',
    },
  });
