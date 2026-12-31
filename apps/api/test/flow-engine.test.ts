// npx tsx --test test/flow-engine.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeConfig, starterConfig } from '../src/modules/chat-flows/flow-config';
import { advance, validateFlow, type FlowConfig, type FlowState } from '../src/modules/chat-flows/flow-engine';

const T0 = new Date('2026-12-31T12:00:00Z').getTime();
function chat(config: FlowConfig, opts: { offHours?: boolean } = {}) {
  let state: FlowState | null = null;
  let t = T0;
  return {
    say(text: string | null, minutes = 1) {
      t += minutes * 60_000;
      const r = advance(config, state, { text, now: new Date(t), contactName: 'Ana Souza', ...opts });
      state = r.state;
      return r;
    },
  };
}
const c = starterConfig();
c.triggers = normalizeConfig({
  triggers: [
    { id: 'p', name: 'Preço', phrases: ['preço', 'quanto custa'], reply: 'A equipe passa o preço.', interrupt: true, then: 'resume' },
    { id: 'o', name: 'Obrigado', phrases: ['obrigado'], match: 'exact', reply: 'Por nada!', then: 'wait' },
    { id: 'c', name: 'Compra', phrases: ['quero comprar um rolo'], reply: 'Certo.', then: 'goto', next: 'suporte' },
  ],
}).triggers;

test('roteiro inicial é válido', () => assert.deepEqual(validateFlow(starterConfig()), []));

test('primeira mensagem: saúda pelo nome e mostra o menu', () => {
  const r = chat(c).say('oi');
  assert.match(r.reply!, /^Olá, Ana!/);
  assert.match(r.reply!, /\*1\* Quero comprar/);
});
test('número solto na primeira mensagem não escolhe opção', () => assert.equal(chat(c).say('2').state.step, 'inicio'));
test('quem já disse o que quer não recebe a pergunta de novo', () => {
  const r = chat(c).say('Oi, preciso de AJUDA com um pedido');
  assert.equal(r.state.step, 'suporte');
  assert.doesNotMatch(r.reply!, /Responda com o número/);
});
test('escolhe por número, por "opção 2", por texto e em mensagens juntadas', () => {
  for (const m of ['2', 'opção 2', '2️⃣', 'já comprei e preciso de ajuda', 'opa\n2']) {
    const k = chat(c);
    k.say('oi');
    assert.equal(k.say(m).state.step, 'suporte', m);
  }
});
test('frase mais específica vence', () => {
  const k = chat(c);
  k.say('oi');
  assert.equal(k.say('quero comprar um rolo').state.step, 'suporte');
});
test('palavra só vale inteira', () => {
  const k = chat(c);
  k.say('oi');
  assert.equal(k.say('imprecoso').events[0]?.kind, 'unmatched');
});
test('pergunta no meio: responde e repete a pergunta sem gravar como resposta', () => {
  const k = chat(c);
  k.say('oi');
  k.say('1');
  const r = k.say('quanto custa?');
  assert.match(r.reply!, /equipe passa o preço[\s\S]*O que você está procurando/);
  assert.deepEqual(r.state.answers, {});
});
test('resposta guardada e passagem para a equipe com silêncio depois', () => {
  const k = chat(c);
  k.say('oi');
  k.say('1');
  const r = k.say('um vaso azul');
  assert.equal(r.state.answers.interesse, 'um vaso azul');
  assert.ok(r.events.some((e) => e.kind === 'handoff'));
  assert.equal(k.say('alguém aí?').reply, null);
  assert.match(k.say('menu').reply!, /Responda com o número/);
});
test('recomeça depois do prazo', () => {
  const k = chat(c);
  k.say('oi');
  assert.ok(k.say('oi', 60 * 25).events.some((e) => e.kind === 'start'));
});
test('não entendeu duas vezes: chama a equipe, nunca fica mudo', () => {
  const k = chat(c);
  k.say('oi');
  assert.match(k.say('xyz').reply!, /Não entendi/);
  const r = k.say('abc');
  assert.ok(r.reply);
  assert.ok(r.events.some((e) => e.kind === 'handoff'));
});
test('pedir atendente vale até no meio da pergunta e respeita o horário', () => {
  const k = chat(c, { offHours: true });
  k.say('oi');
  k.say('1');
  assert.match(k.say('quero um atendente').reply!, /não está atendendo agora/);
});
test('foto: na pergunta vale como resposta; várias fotos soltas geram um aviso só', () => {
  const k = chat(c);
  k.say('oi');
  assert.match(k.say(null).reply!, /Recebi seu arquivo/);
  assert.equal(k.say(null).reply, null);
  k.say('2');
  assert.equal(k.say(null).state.answers.problema, '[arquivo enviado]');
});
test('formato errado insiste duas vezes e depois aceita', () => {
  const cfg = starterConfig();
  Object.assign(cfg.steps.find((s) => s.id === 'interesse')!, { validation: 'email', invalid_text: 'Qual o e-mail?' });
  const k = chat(cfg);
  k.say('oi');
  k.say('1');
  assert.equal(k.say('x').reply, 'Qual o e-mail?');
  k.say('x');
  assert.equal(k.say('não tenho').state.answers.interesse, 'não tenho');
});
test('validação acusa menu solto, passo apagado e mensagens em círculo', () => {
  const cfg = starterConfig();
  cfg.steps[0]!.options![0]!.next = null;
  cfg.steps[0]!.options![1]!.next = 'sumiu';
  cfg.steps.push({ id: 'a', name: 'A', kind: 'message', text: 'a', next: 'b' }, { id: 'b', name: 'B', kind: 'message', text: 'b', next: 'a' });
  const p = validateFlow(cfg).join('\n');
  assert.match(p, /não leva a lugar nenhum/);
  assert.match(p, /foi apagado/);
  assert.match(p, /voltam para elas mesmas/);
  assert.ok(chat({ ...cfg, start_step: 'a' }).say('oi').reply); // não trava
});
test('lixo do navegador vira um roteiro inteiro', () => {
  for (const x of [null, 5, [], { steps: [null, { kind: 'x' }], triggers: 'a', handoff: { pause_hours: 1e9 } }]) {
    const n = normalizeConfig(x);
    validateFlow(n);
    assert.ok(n.handoff.pause_hours <= 168);
  }
});
test('sem nome conhecido a frase fecha sozinha', () => {
  const say = (greeting: string, contactName: string | null) =>
    advance({ ...starterConfig(), greeting }, null, { text: 'oi', now: new Date(), contactName }).reply!.split('\n\n')[0];
  assert.equal(say('Oi, {{nome}}! Aqui é a loja.', 'MARIA 🌸'), 'Oi, Maria! Aqui é a loja.');
  assert.equal(say('Oi, {{nome}}! Aqui é a loja.', '🔥'), 'Oi! Aqui é a loja.');
  assert.equal(say('Oi {{nome}}, tudo bem?', null), 'Oi, tudo bem?');
  assert.equal(say('{{nome}}, seu pedido saiu.', null), 'Seu pedido saiu.');
  assert.equal(say('Certo! {{ nome }}, já volto.', null), 'Certo! Já volto.');
});
