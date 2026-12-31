// npx tsx --test test/chat-flows.service.test.ts
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ChatFlowsService } from '../src/modules/chat-flows/chat-flows.service';
import { starterConfig } from '../src/modules/chat-flows/flow-config';
import { fakeDb, type Row } from './fake-db';

function setup(change: (c: ReturnType<typeof starterConfig>) => void = () => {}, llm: () => Promise<{ text: string }> = async () => { throw new Error('sem chave'); }) {
  const db = fakeDb();
  const sent: string[] = [];
  const llmCalls: Row[] = [];
  const config = starterConfig();
  config.delay_seconds = 0;
  config.steps.find((s) => s.id === 'interesse')!.actions = [{ type: 'create_deal', pipeline_id: 'P', stage_id: 'E1' }, { type: 'add_tag', tag: 'farm' }];
  change(config);
  Object.assign(db.t, {
    conversations: [{ id: 'C', org_id: 'O', contact_id: 'K', channel_id: 'H', assigned_to: null }, { id: 'C2', org_id: 'O', contact_id: 'K2', channel_id: 'OUTRO', assigned_to: null }],
    contacts: [{ id: 'K', org_id: 'O', name: 'Ana Souza', tags: [] }],
    org_members: [{ org_id: 'O', user_id: 'U', status: 'active', role: 'owner' }],
    chat_flows: [{ id: 'F', org_id: 'O', channel_id: 'H', is_active: true, published: config }],
  });
  const locks = new Set<string>();
  const service = new ChatFlowsService(
    { adminClient: db } as any,
    { send: async (m: Row) => (sent.push(m.content.body), { channel_message_id: 'x' }) } as any,
    { notifyOutbound: async () => {} } as any,
    { isWithinBusinessHours: async () => true } as any,
    { acquire: async (n: string) => (locks.has(n) ? false : !!locks.add(n)), release: async (n: string) => void locks.delete(n) } as any,
    { chat: async (r: Row) => (llmCalls.push(r), llm()) } as any,
  );
  const receive = (text: string | null, extra: Row = {}, conv = 'C') => {
    const id = randomUUID();
    db.from('messages').insert({ id, org_id: 'O', conversation_id: conv, direction: 'inbound', sender_type: 'contact', content_type: text ? 'text' : 'image', content: {}, plain_text: text, ...extra }).then(() => {});
    return service.handle('O', conv, id);
  };
  return { db, sent, llmCalls, receive, config };
}

test('caminho completo: responde, cria um cartão, etiqueta, avisa a equipe e guarda as respostas', async () => {
  const s = setup();
  assert.equal(await s.receive('oi'), true);
  await s.receive('1');
  await s.receive('um vaso azul');
  assert.equal(s.sent.length, 3);
  assert.equal(s.db.t.deals!.length, 1);
  assert.deepEqual(s.db.t.contacts![0]!.tags, ['farm']);
  assert.equal(s.db.t.tasks!.length, 1);
  assert.match(s.db.t.tasks![0]!.description, /um vaso azul/);
  assert.match(s.db.t.messages!.find((m) => m.is_internal_note)!.plain_text, /um vaso azul/);
  assert.match(s.db.t.deal_activities![0]!.description, /um vaso azul/);
  await s.receive('alô?');
  assert.equal(s.sent.length, 3, 'calado depois de passar para a equipe');
});
test('canal sem menu ligado segue para o atendimento antigo', async () => {
  const s = setup();
  assert.equal(await s.receive('oi', {}, 'C2'), false);
  s.db.t.chat_flows![0]!.is_active = false;
  assert.equal(await s.receive('oi'), false);
  assert.equal(s.sent.length, 0);
});
test('três mensagens seguidas recebem uma resposta só', async () => {
  const s = setup((c) => (c.delay_seconds = 0.05));
  await Promise.all([s.receive('oi'), s.receive('tudo bem?'), s.receive('preciso de ajuda')]);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0]!, /Conte o que aconteceu/);
});
test('equipe respondeu (painel ou celular): robô não fala por cima', async () => {
  const s = setup();
  await s.receive('oi');
  s.db.t.messages!.push({ id: 'h', org_id: 'O', conversation_id: 'C', direction: 'outbound', sender_type: 'agent', is_internal_note: false, created_at: new Date().toISOString() });
  await s.receive('2');
  assert.equal(s.sent.length, 1);
});
test('mensagem antiga entregue com atraso não é respondida', async () => {
  const s = setup();
  await s.receive('oi', { created_at: new Date(Date.now() - 5 * 3_600_000).toISOString() });
  assert.equal(s.sent.length, 0);
});
test('IA desligada nunca é chamada', async () => {
  const s = setup();
  await s.receive('oi');
  await s.receive('xyz');
  assert.equal(s.llmCalls.length, 0);
});
test('IA ligada: sem ferramentas; falha ou palavra proibida cai no roteiro', async () => {
  let text = '{"reply":"Entre 200 e 220 graus."}';
  const s = setup((c) => (c.ai = { enabled: true, instructions: 'PLA: 200 a 220 graus', forbidden_words: ['segredo'] }), async () => ({ text }));
  await s.receive('oi');
  await s.receive('qual a temperatura?');
  assert.equal(s.sent.at(-1), 'Entre 200 e 220 graus.');
  assert.equal('tools' in s.llmCalls[0]!, false);
  text = '{"reply":"É o Segredo."}';
  await s.receive('hum?');
  assert.match(s.sent.at(-1)!, /Não entendi/);
  text = 'quebrado';
  await s.receive('hein?');
  assert.match(s.sent.at(-1)!, /Vou chamar alguém/);
});
