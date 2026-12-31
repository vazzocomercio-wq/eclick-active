import { primeiroNome } from '../../common/primeiro-nome.util';

/**
 * Motor do atendimento por menu. Funções puras: não leem banco, não enviam nada
 * e não chamam IA. O mesmo código atende o cliente e roda o simulador do painel.
 */

export type FlowAction =
  | { type: 'create_deal'; pipeline_id: string; stage_id: string }
  | { type: 'add_tag'; tag: string }
  | { type: 'notify_team'; message: string }
  /** Passa para uma pessoa: avisa a equipe e o robô se cala. */
  | { type: 'handoff' };

export interface FlowOption {
  label: string;
  /** O que a pessoa pode escrever em vez do número. */
  keywords: string[];
  next: string | null;
}

export interface FlowStep {
  id: string;
  name: string;
  kind: 'menu' | 'question' | 'message';
  text: string;
  /** menu */
  options?: FlowOption[];
  /** question */
  save_as?: string;
  validation?: 'any' | 'number' | 'email';
  /** 'order' = a resposta é o número de um pedido: consulta a situação dele. */
  lookup?: 'order' | null;
  invalid_text?: string;
  /** question/message: passo seguinte. null = o roteiro termina aqui. */
  next?: string | null;
  actions?: FlowAction[];
}

export interface FlowTrigger {
  id: string;
  name: string;
  phrases: string[];
  /** 'contains' = a frase aparece na mensagem; 'exact' = a mensagem é só a frase. */
  match: 'contains' | 'exact';
  reply: string;
  /** Responde mesmo no meio de uma pergunta, e depois repete a pergunta. */
  interrupt: boolean;
  /** Depois da resposta: volta de onde parou, vai a um passo ou só espera. */
  then: 'resume' | 'goto' | 'wait';
  next?: string | null;
  actions?: FlowAction[];
}

export interface FlowConfig {
  greeting: string;
  start_step: string;
  steps: FlowStep[];
  triggers: FlowTrigger[];
  fallback: { text: string; max_misses: number };
  media_text: string;
  handoff: { keywords: string[]; text: string; off_hours_text: string; pause_hours: number };
  /** Horas sem conversa até recomeçar da saudação. */
  reset_hours: number;
  /** Espera antes de responder, para juntar mensagens mandadas em sequência. */
  delay_seconds: number;
  /** Base de conhecimento: responde o que não é opção nem gatilho. */
  knowledge: { enabled: boolean; check_text: string };
  /** Procura no catálogo da loja do canal. Preço só com show_price. */
  products: { enabled: boolean; show_price: boolean; store_url: string };
  /** Só texto entra e só texto sai: a IA não tem ferramenta nenhuma. */
  ai: { enabled: boolean; instructions: string; forbidden_words: string[] };
}

export interface FlowState {
  step: string | null;
  answers: Record<string, string>;
  misses: number;
  /** ISO. Até lá uma pessoa está atendendo e o robô fica calado. */
  paused_until: string | null;
  last_at: string;
  last_was_media?: boolean;
  /** Mensagens já tratadas (controle do serviço). */
  processed_ids?: string[];
  /** Resposta da base esperando o cliente dizer se ajudou. */
  checking?: string | null;
  /** Respostas parecidas oferecidas por número. */
  choices?: string[];
}

export interface FoundAnswer {
  id: string;
  title: string;
  reply: string;
  image_urls: string[];
  link: string | null;
}

/** O que o serviço buscou a pedido do motor (ver FlowResult.needs). */
export interface FlowFound {
  /** Certeza alta: vem uma só. Dúvida: vêm até três para o cliente escolher. */
  answers?: FoundAnswer[];
  products?: Array<{ name: string; price: number | null; image_url: string | null; link: string | null }>;
  /** Texto da situação do pedido; null = não achou; 'error' = consulta falhou. */
  order?: string | null;
}

export interface FlowInput {
  text: string | null;
  now: Date;
  contactName?: string | null;
  offHours?: boolean;
  found?: FlowFound;
}

export interface FlowEvent {
  kind:
    | 'start' | 'option' | 'trigger' | 'answer' | 'unmatched' | 'handoff' | 'ai'
    | 'answered' | 'helped' | 'not_helped' | 'order';
  ref?: string;
  text?: string;
}

export interface FlowResult {
  state: FlowState;
  reply: string | null;
  actions: FlowAction[];
  events: FlowEvent[];
  images?: string[];
  /** O motor não lê banco: pede a busca e é chamado de novo com `found`. */
  needs?: { kind: 'search'; text: string } | { kind: 'answer'; id: string } | { kind: 'order'; reference: string };
}

const HOUR = 3_600_000;
const MAX_HOPS = 12;
const YES = ['sim', 'ajudou', 'resolveu', 'deu certo', 'funcionou', 'obrigado', 'obrigada', 'valeu', 'perfeito', 'show', 'entendi', 's', 'ss'];
const NO = ['não', 'nao ajudou', 'não resolveu', 'não adiantou', 'não deu certo', 'continua', 'ainda não', 'n', 'nn', 'não era isso', 'já fiz isso', 'já tentei'];

/** "meu pedido é 2000012345678" → 2000012345678. Aceita número do ML, da Shopee e da loja. */
export function orderReference(text: string): string | null {
  const parts = text.toUpperCase().match(/[A-Z0-9][A-Z0-9-]{6,38}[A-Z0-9]/g) ?? [];
  const good = parts.filter((p) => (p.match(/\d/g) ?? []).length >= 4 && !/^\d{2}-\d{2}-\d{4}$/.test(p));
  return good.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** minúsculas, sem acento, sem pontuação, um espaço entre palavras. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u20e3\ufe0f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Tamanho da maior frase encontrada como palavra inteira (0 = nenhuma). */
export function matchScore(text: string, phrases: string[], exact = false): number {
  const t = normalize(text);
  let best = 0;
  for (const raw of phrases) {
    const p = normalize(raw);
    if (!p) continue;
    if (exact ? t === p : ` ${t} `.includes(` ${p} `)) best = Math.max(best, p.length);
  }
  return best;
}

const stepById = (c: FlowConfig, id: string | null | undefined): FlowStep | undefined =>
  id ? c.steps.find((s) => s.id === id) : undefined;

export function renderStep(step: FlowStep): string {
  if (step.kind !== 'menu') return step.text;
  const lines = (step.options ?? []).map((o, i) => `*${i + 1}* ${o.label}`);
  return [step.text, lines.join('\n')].filter((x) => x.trim()).join('\n');
}

/** Número digitado ("2", "opção 2", "2️⃣") ou o próprio texto da opção. */
function pickedByNumber(step: FlowStep, text: string): FlowOption | null {
  const options = step.options ?? [];
  // De baixo para cima: em mensagens juntadas ("oi" + "2"), vale a última.
  for (const line of text.split('\n').reverse()) {
    const t = normalize(line);
    if (!t) continue;
    const n = /^(?:opcao |numero |n )?(\d{1,2})$/.exec(t);
    const option = n ? options[Number(n[1]) - 1] : options.find((o) => normalize(o.label) === t);
    if (option) return option;
  }
  return null;
}

type Choice = { option: FlowOption } | { trigger: FlowTrigger } | null;

/** Entre opções e gatilhos, vence a frase mais específica (mais longa). */
function choose(options: FlowOption[], triggers: FlowTrigger[], text: string): Choice {
  let best = 0;
  let choice: Choice = null;
  for (const option of options) {
    const s = matchScore(text, option.keywords);
    if (s > best) [best, choice] = [s, { option }];
  }
  for (const trigger of triggers) {
    const s = matchScore(text, trigger.phrases, trigger.match === 'exact');
    if (s > best) [best, choice] = [s, { trigger }];
  }
  return choice;
}

function validAnswer(step: FlowStep, text: string): boolean {
  if (step.validation === 'number') return /\d/.test(text);
  if (step.validation === 'email') return /[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(text);
  return text.trim().length > 0;
}

export const newState = (now: Date): FlowState => ({
  step: null,
  answers: {},
  misses: 0,
  paused_until: null,
  last_at: now.toISOString(),
});

export function advance(config: FlowConfig, previous: FlowState | null, input: FlowInput): FlowResult {
  const { now } = input;
  const typed = input.text?.trim() ?? '';
  const restart = !!previous && normalize(typed) === 'menu';
  const events: FlowEvent[] = [];
  const actions: FlowAction[] = [];
  const out: string[] = [];

  if (!restart && previous?.paused_until && new Date(previous.paused_until) > now) {
    return { state: { ...previous, last_at: now.toISOString() }, reply: null, actions, events };
  }
  const isNew =
    !previous ||
    !!previous.paused_until ||
    now.getTime() - new Date(previous.last_at).getTime() > config.reset_hours * HOUR;
  const state: FlowState = isNew
    ? { ...newState(now), processed_ids: previous?.processed_ids }
    : { ...previous, answers: { ...previous.answers }, last_at: now.toISOString() };
  const wasMedia = state.last_was_media === true;
  state.last_was_media = false;
  const checking = isNew ? null : (state.checking ?? null);
  const choices = isNew ? [] : (state.choices ?? []);
  state.checking = null;
  state.choices = undefined;
  const images: string[] = [];
  const need = (needs: NonNullable<FlowResult['needs']>): FlowResult => ({
    state: previous ?? newState(now),
    reply: null,
    actions: [],
    events: [],
    needs,
  });

  const say = (text: string | undefined) => {
    if (text?.trim()) out.push(text.trim());
  };
  let handedOff = false;
  const handoff = () => {
    if (handedOff) return;
    handedOff = true;
    say(input.offHours && config.handoff.off_hours_text.trim() ? config.handoff.off_hours_text : config.handoff.text);
    state.paused_until = new Date(now.getTime() + config.handoff.pause_hours * HOUR).toISOString();
    state.step = null;
    events.push({ kind: 'handoff' });
  };
  const run = (list: FlowAction[] | undefined) => {
    let toHuman = false;
    for (const a of list ?? []) {
      if (a.type === 'handoff') toHuman = true;
      else actions.push(a);
    }
    if (toHuman) handoff();
  };
  const goTo = (id: string | null | undefined) => {
    let step = stepById(config, id);
    state.step = null;
    for (let hops = 0; step && hops < MAX_HOPS && !handedOff; hops++) {
      say(renderStep(step));
      run(step.actions);
      if (step.kind !== 'message') {
        if (!handedOff) state.step = step.id;
        return;
      }
      step = stepById(config, step.next);
    }
  };
  const finish = (): FlowResult => {
    const reply = withName(out.join('\n\n'), primeiroNome(input.contactName))
      .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => state.answers[k] ?? '')
      .replace(/[ \t]+([,!?.])/g, '$1');
    return { state, reply: reply || null, actions, events, images: [...new Set(images)].slice(0, 3) };
  };
  const giveAnswer = (a: FoundAnswer) => {
    events.push({ kind: 'answered', ref: a.id, text: typed.slice(0, 500) });
    state.misses = 0;
    state.checking = a.id;
    say([a.reply, a.link ? `Mais detalhes: ${a.link}` : ''].filter(Boolean).join('\n\n'));
    images.push(...a.image_urls);
    say(config.knowledge.check_text);
  };
  /** Base, depois catálogo. false = nada serviu. */
  const useFound = (found: FlowFound): boolean => {
    const answers = found.answers ?? [];
    if (answers.length === 1) {
      giveAnswer(answers[0]!);
      return true;
    }
    if (answers.length > 1) {
      state.misses = 0;
      state.choices = answers.map((a) => a.id);
      const lines = answers.map((a, i) => `*${i + 1}* ${a.title}`);
      say(`Sua dúvida é sobre um destes assuntos? Responda com o número:\n${lines.join('\n')}\n*${answers.length + 1}* Nenhum destes`);
      return true;
    }
    const products = found.products ?? [];
    if (!products.length) return false;
    state.misses = 0;
    events.push({ kind: 'answered', ref: 'catalogo', text: typed.slice(0, 500) });
    const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    say(
      `Encontrei no nosso catálogo:\n\n${products
        .map((p) => [`*${p.name}*`, config.products.show_price && p.price ? money(p.price) : '', p.link ?? ''].filter(Boolean).join('\n'))
        .join('\n\n')}`,
    );
    images.push(...products.flatMap((p) => (p.image_url ? [p.image_url] : [])));
    say('Quer falar com a equipe sobre algum deles? Escreva *atendente*. Para ver as opções, escreva *menu*.');
    return true;
  };
  const useTrigger = (t: FlowTrigger) => {
    events.push({ kind: 'trigger', ref: t.id });
    state.misses = 0;
    say(t.reply);
    run(t.actions);
    if (handedOff) return;
    if (t.then === 'goto') goTo(t.next);
    else if (t.then === 'resume') {
      const current = stepById(config, state.step);
      if (current) say(renderStep(current));
      else goTo(config.start_step);
    }
  };
  const useOption = (o: FlowOption) => {
    events.push({ kind: 'option', ref: o.label });
    state.misses = 0;
    goTo(o.next);
  };

  if (isNew) {
    events.push({ kind: 'start' });
    say(config.greeting);
  }

  const text = typed;
  const current = stepById(config, state.step);

  // Foto, áudio ou documento sem texto.
  if (!text) {
    state.last_was_media = true;
    if (isNew) goTo(config.start_step);
    else if (current?.kind === 'question' && (current.validation ?? 'any') === 'any') {
      if (current.save_as) state.answers[current.save_as] = '[arquivo enviado]';
      events.push({ kind: 'answer', ref: current.id });
      goTo(current.next);
    } else if (!wasMedia) say(config.media_text);
    return finish();
  }

  // "menu" recomeça de qualquer ponto, até depois de passar para a equipe.
  if (restart) {
    state.misses = 0;
    goTo(config.start_step);
    return finish();
  }

  // Pedir uma pessoa vale em qualquer ponto.
  if (matchScore(text, config.handoff.keywords) > 0) {
    handoff();
    return finish();
  }

  // Escolha entre respostas parecidas.
  if (choices.length) {
    const n = Number(/^(?:opcao |numero )?(\d{1,2})$/.exec(normalize(text))?.[1] ?? 0);
    if (n >= 1 && n <= choices.length) {
      if (!input.found) return need({ kind: 'answer', id: choices[n - 1]! });
      if (useFound(input.found)) return finish();
    }
    if (n === choices.length + 1) {
      events.push({ kind: 'unmatched', text: 'Nenhum dos assuntos sugeridos serviu' });
      say('Tudo bem! Escreva *atendente* para falar com a equipe, ou escolha:');
      goTo(config.start_step);
      return finish();
    }
  }

  // "Isso ajudou?"
  if (checking && normalize(text).split(' ').length <= 5) {
    if (matchScore(text, NO) > 0 || normalize(text) === '2') {
      events.push({ kind: 'not_helped', ref: checking });
      handoff();
      return finish();
    }
    if (matchScore(text, YES) > 0 || normalize(text) === '1') {
      events.push({ kind: 'helped', ref: checking });
      say('Que bom! Se precisar de mais alguma coisa, é só escrever aqui.');
      return finish();
    }
  }

  const orderStep = (step: FlowStep): FlowResult => {
    const reference = orderReference(text);
    if (reference) {
      if (input.found?.order === undefined) return need({ kind: 'order', reference });
      const status = input.found.order;
      if (status === 'error') {
        events.push({ kind: 'order', ref: 'erro' });
        say('Não consegui consultar seu pedido agora.');
        handoff();
        return finish();
      }
      if (step.save_as) state.answers[step.save_as] = reference;
      if (status) {
        events.push({ kind: 'order', ref: 'encontrado' });
        state.misses = 0;
        say(status);
        goTo(step.next);
        return finish();
      }
      events.push({ kind: 'order', ref: 'nao_encontrado' });
      state.step = step.id;
    }
    state.misses += 1;
    if (state.misses > config.fallback.max_misses) handoff();
    else say((reference ? step.invalid_text : '') || step.text);
    return finish();
  };
  /** "cadê meu pedido 2000…": já trouxe o número, não pergunta de novo. */
  const orderTarget = (id: string | null | undefined): FlowStep | null => {
    const s = id ? config.steps.find((x) => x.id === id) : null;
    return s?.kind === 'question' && s.lookup === 'order' && orderReference(text) ? s : null;
  };

  if (current?.kind === 'question' && current.lookup === 'order') {
    const c = orderReference(text) ? null : choose([], config.triggers.filter((t) => t.interrupt), text);
    if (c && 'trigger' in c && !(c.trigger.then === 'goto' && c.trigger.next === current.id)) {
      state.step = null;
      useTrigger(c.trigger);
      return finish();
    }
    // Mudou de assunto: responde a dúvida em vez de insistir no número.
    const digits = (text.match(/\d/g) ?? []).length;
    if (!c && digits < 4 && normalize(text).length >= 3 && (config.knowledge.enabled || config.products.enabled)) {
      if (!input.found) return need({ kind: 'search', text });
      state.step = null;
      if (useFound(input.found)) return finish();
      state.step = current.id;
      events.push({ kind: 'unmatched', text: text.slice(0, 500) });
    }
    return orderStep(current);
  }

  if (current?.kind === 'question') {
    const c = choose([], config.triggers.filter((t) => t.interrupt), text);
    if (c && 'trigger' in c) {
      useTrigger(c.trigger);
      return finish();
    }
    // Depois de duas tentativas aceita como veio: não vale perder o cliente por formato.
    if (!validAnswer(current, text) && state.misses < 2) {
      state.misses += 1;
      say(current.invalid_text || current.text);
      return finish();
    }
    state.misses = 0;
    if (current.save_as) state.answers[current.save_as] = text.slice(0, 1000);
    events.push({ kind: 'answer', ref: current.id });
    goTo(current.next);
    return finish();
  }

  const menu = current?.kind === 'menu' ? current : stepById(config, config.start_step);
  // Na primeira mensagem ninguém viu o menu ainda: "2" não é uma escolha.
  const numbered = menu && !isNew ? pickedByNumber(menu, text) : null;
  if (numbered) {
    useOption(numbered);
    return finish();
  }
  const c = choose(menu?.options ?? [], config.triggers, text);
  const target = c && orderTarget('option' in c ? c.option.next : c.trigger.then === 'goto' ? c.trigger.next : null);
  if (target) return orderStep(target);
  const canSearch = !c && (config.knowledge.enabled || config.products.enabled) && normalize(text).length >= 3;
  if (canSearch && !input.found) return need({ kind: 'search', text });
  if (c && 'option' in c) useOption(c.option);
  else if (c) useTrigger(c.trigger);
  else if (canSearch && useFound(input.found!)) return finish();
  else if (isNew) goTo(config.start_step);
  else {
    events.push({ kind: 'unmatched', text: text.slice(0, 500) });
    state.misses += 1;
    if (state.misses >= config.fallback.max_misses) handoff();
    else {
      say(config.fallback.text);
      if (menu) {
        say(renderStep(menu));
        state.step = menu.id;
      }
    }
  }
  return finish();
}

/** Sem nome conhecido a frase se fecha: "Oi, {{nome}}!" vira "Oi!". */
function withName(text: string, name: string | null): string {
  if (name) return text.replace(/\{\{\s*nome\s*\}\}/g, () => name);
  return text
    .replace(/(^|\n|[.!?][ \t]+)\{\{\s*nome\s*\}\}[ \t]*[,!:]?[ \t]*(\p{L}?)/gu, (_, before: string, next: string) => before + next.toUpperCase())
    .replace(/[ \t]*,?[ \t]*\{\{\s*nome\s*\}\}/g, '');
}

/** Problemas que impedem publicar, em linguagem de quem usa o painel. */
export function validateFlow(c: FlowConfig): string[] {
  const p: string[] = [];
  const ids = new Set<string>();
  const known = (id: string | null | undefined) => !id || c.steps.some((s) => s.id === id);
  if (!c.greeting?.trim()) p.push('Escreva a saudação.');
  if (!stepById(c, c.start_step)) p.push('Escolha a primeira pergunta depois da saudação.');
  if (!c.fallback?.text?.trim()) p.push('Escreva a resposta para quando ele não entender.');
  if (!c.handoff?.text?.trim()) p.push('Escreva o aviso de que a equipe vai atender.');
  for (const s of c.steps) {
    const n = `"${s.name || 'sem nome'}"`;
    if (ids.has(s.id)) p.push(`O passo ${n} está repetido.`);
    ids.add(s.id);
    if (!s.text?.trim()) p.push(`O passo ${n} está sem texto.`);
    if (s.kind === 'menu') {
      if (!s.options?.length) p.push(`O menu ${n} não tem opções.`);
      for (const o of s.options ?? []) {
        if (!o.label.trim()) p.push(`O menu ${n} tem uma opção sem texto.`);
        if (!o.next) p.push(`No menu ${n}, a opção "${o.label}" não leva a lugar nenhum.`);
        else if (!known(o.next)) p.push(`No menu ${n}, a opção "${o.label}" leva a um passo que foi apagado.`);
      }
    } else if (!known(s.next)) p.push(`O passo ${n} leva a um passo que foi apagado.`);
    for (const a of s.actions ?? []) checkAction(a, n, p);
  }
  for (const t of c.triggers) {
    const n = `"${t.name || 'sem nome'}"`;
    if (!t.phrases.some((x) => normalize(x))) p.push(`O gatilho ${n} não tem palavras.`);
    if (!t.reply?.trim() && t.then !== 'goto' && !t.actions?.some((a) => a.type === 'handoff'))
      p.push(`O gatilho ${n} não responde nada.`);
    if (t.then === 'goto' && (!t.next || !known(t.next))) p.push(`O gatilho ${n} leva a um passo que não existe.`);
    for (const a of t.actions ?? []) checkAction(a, n, p);
  }
  // Mensagens que só se ligam entre si repetiriam sem parar.
  for (const s of c.steps.filter((x) => x.kind === 'message')) {
    const seen = new Set<string>();
    let cur: FlowStep | undefined = s;
    while (cur?.kind === 'message' && !cur.actions?.some((a) => a.type === 'handoff')) {
      if (seen.has(cur.id)) {
        p.push(`As mensagens a partir de "${s.name}" voltam para elas mesmas.`);
        break;
      }
      seen.add(cur.id);
      cur = stepById(c, cur.next);
    }
  }
  return [...new Set(p)];
}

function checkAction(a: FlowAction, n: string, p: string[]): void {
  if (a.type === 'create_deal' && (!a.pipeline_id || !a.stage_id)) p.push(`Em ${n}, escolha o funil e a etapa.`);
  if (a.type === 'add_tag' && !a.tag.trim()) p.push(`Em ${n}, escreva a etiqueta.`);
}
