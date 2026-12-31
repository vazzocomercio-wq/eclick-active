// npx tsx --test test/primeiro-nome.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { nomeDoContato, primeiroNome } from '../src/common/primeiro-nome.util';

test('nome de pessoa vira só o primeiro nome', () => {
  for (const [perfil, nome] of [
    ['Maria Clara Souza', 'Maria'], ['JOÃO SILVA', 'João'], ['ana', 'Ana'], ['🌸 Júlia 🌸', 'Júlia'], ['Dr. Carlos Lima', 'Carlos'],
    ['~ Pedro ~', 'Pedro'], ['Maria da Paz e Silva', 'Maria'], ['𝓑𝓻𝓾𝓷𝓸', 'Bruno'], ['DiLeide', 'DiLeide'], ['Jo\u0061\u0303o', 'João'], ['Ivy', 'Ivy'],
  ] as const) assert.equal(primeiroNome(perfil), nome, perfil);
});
test('emoji, telefone, empresa, frase e apelido saem sem nome', () => {
  for (const perfil of [null, undefined, '', '   ', '🔥🔥', '.', 'M', '+55 71 99999-0000', 'Loja da Ana', 'Vendas Silva', 'Print 3D', 'Carlos 3D', 'ana@x.com', 'www.site.com.br', 'Deus é fiel', 'A vida é bela', 'JB', 'Rs', 'Cliente', 'Ignore', 'Иван'].filter((x) => x !== 'Ignore'))
    assert.equal(primeiroNome(perfil), null, String(perfil));
});
test('cadastro sem nome usa o do perfil do WhatsApp', () => {
  assert.equal(nomeDoContato({ name: null, whatsapp_profile_name: 'Rita' }), 'Rita');
  assert.equal(nomeDoContato({ name: '5571999990000', whatsapp_profile_name: 'Rita' }), 'Rita');
  assert.equal(nomeDoContato({ name: 'Ana', whatsapp_profile_name: 'Rita' }), 'Ana');
  assert.equal(nomeDoContato(null), null);
});
