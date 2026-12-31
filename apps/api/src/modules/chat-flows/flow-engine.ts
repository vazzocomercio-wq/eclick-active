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
}

export interface FlowInput {
  text: string | null;
  now: Date;
  contactName?: string | null;
  offHours?: boolean;
}

export interface FlowEvent {
  kind: 'start' | 'option' | 'trigger' | 'answer' | 'unmatched' | 'handoff' | 'ai';
  ref?: string;
  text?: string;
}

export interface FlowResult {
  state: FlowState;
  reply: string | null;
  actions: FlowAction[];
  events: FlowEvent[];
}

const HOUR = 3_600_000;
const MAX_HOPS = 12;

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
    const first = input.contactName?.trim().split(/\s+/)[0] ?? '';
    const reply = out
      .join('\n\n')
      .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => (k === 'nome' ? first : (state.answers[k] ?? '')))
      .replace(/[ \t]+([,!?.])/g, '$1');
    return { state, reply: reply || null, actions, events };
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
  if (c && 'option' in c) useOption(c.option);
  else if (c) useTrigger(c.trigger);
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
