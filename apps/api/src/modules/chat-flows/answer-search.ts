/**
 * Busca na base de conhecimento sem IA: compara as palavras do cliente com as
 * formas de perguntar de cada resposta. Funções puras.
 */
import { normalize } from './flow-engine';

export interface SearchableAnswer {
  id: string;
  title: string;
  questions: string[];
  reply: string;
}

const STOP = new Set(
  ('a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela para pra pro com sem que e ou se eu voce voces vc vcs ele ela eles elas ' +
    'me te lhe meu minha seu sua esse essa este esta isso isto aquele aquela ao aos mais muito tem ter tenho qual quais como quando onde porque pq ' +
    'oi ola bom boa dia tarde noite obrigado obrigada favor gostaria queria quero saber pode posso podem ser foi era sao estou esta estao ta to vai ' +
    'fazer faz feito fica ficar ficando sobre aqui ai la ja so tambem algum alguma gente amigo sim nao ne tudo bem filamento filamentos rolo impressora impressao imprimir imprimo impressoras 3d ' +
    'comprar compra comprei compro comprando compramos vender vende vendem vendo estar estara estava estavam estao hoje agora ainda ontem amanha ja ' +
    'preciso precisa precisando dizer diz sabe sabem saberia confirmar consigo consegue conseguem conseguir chega chegar chegou chegaram veio vem vieram ' +
    'mandar mandaram enviar enviaram enviado recebi usar uso usando utilizar anuncio produto coisa certo mesmo outra outro outros outras duvida ' +
    'informacao pergunta resposta ajuda ajudar porem pois sendo ser seria tenha teria teriam havia nada toda todo todos todas hora cada antes depois ' +
    'desse deste dessa desta nesse nessa nele nela dele dela ele deu dar da dia dias agradeco grato grata ate').split(' '),
);

/** Jeitos diferentes de dizer a mesma coisa viram a mesma palavra. */
const SAME: Record<string, string> = {};
for (const group of [
  'entupir entupido entupiu entope entupindo entupimento clog travado obstruido',
  'grudar gruda grudando grudou cola colando adere aderindo adesao aderencia descola descolando descolou desgruda desgrudando',
  'empenar empenando empenou empenamento warp warping levantando entorta entortando',
  'fio fios fiapo fiapos stringing teia cabelo cabelinho',
  'umido umidade umida molhado',
  'secar secagem seca seco dryer secador estufa',
  'temperatura temp graus grau temperaturas',
  'carretel spool bobina carreteis',
  'quebrar quebra quebrando quebrou quebradico quebradica partindo parte ressecado',
  'no nos enroscado enroscou embolado embolou emaranhado trancado trancou enrolado enrosca',
  'ams cfs mmu alimentador multicor',
  'velocidade rapido rapida velocidades mms',
  'chapa mesa pei bed',
  'costura seam',
  'brilho brilhante fosco fosca brilha',
  'comida alimento alimentos alimenticio alimentar louca copo prato',
  'crianca criancas brinquedo brinquedos bebe filho',
  'sol calor carro externa externo exterior esquenta derrete derreter',
  'metros metro rende rendimento',
  'bico nozzle hotend',
  'camada camadas layer',
  'compativel compativeis serve servem servir funciona funcionam encaixa encaixam cabe cabem entra',
  'a1 a2l p1s p1p p2s x1 x1c k1 k2 k10 ender kobra bambu bambulab creality anycubic elegoo flashforge kobra',
  'solta soltando soltou soltar abrindo abriu separando rachando rachou',
  'baixo base',
  'furado furada rasgado rasgada aberto aberta vacuo',
  'errado errada trocado trocada',
  'crianca infantil anos',
  'desenrolar puxando puxa patinando',
  'cheiro toxico fumaca fumo ventilacao',
  'guardar armazenar armazenamento guardo',
]) {
  const words = group.split(' ');
  for (const w of words) SAME[w] ??= words[0]!;
}

function stem(w: string): string {
  if (w.length <= 4 || /\d/.test(w)) return w;
  const one = w.replace(/(oes|aes)$/, 'ao').replace(/s$/, '');
  const cut = one.replace(/(ando|endo|indo|aram|eram|iram|ada|ado|ida|ido|ar|er|ir|ou|a|o|e)$/, '');
  // "sólido" não pode virar "sol".
  return cut.length >= 4 ? cut : one.replace(/[aoe]$/, '');
}

export function terms(text: string): string[] {
  const out: string[] = [];
  for (const w of normalize(text).split(' ')) {
    // "no" sozinho é preposição; o nó do carretel chega como "enroscado", "embolado".
    if (!w || STOP.has(w)) continue;
    out.push(stem(SAME[w] ?? w));
  }
  return [...new Set(out)];
}

/** Letras trocadas ("entupio", "temperartura") ainda contam. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

export interface Hit<T> {
  answer: T;
  score: number;
}

/**
 * Nota de 0 a 1: quanto da pergunta foi reconhecido numa das formas de
 * perguntar, com mais peso para palavras raras na base.
 */
export function searchAnswers<T extends SearchableAnswer>(answers: T[], text: string, limit = 3): Hit<T>[] {
  const asked = terms(text);
  if (!asked.length || !answers.length) return [];
  const docs = answers.map((a) => ({ a, ways: [a.title, ...a.questions].map(terms).filter((t) => t.length) }));
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d.ways.flat())) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log(1 + docs.length / (1 + (df.get(t) ?? 0)));
  const known = asked.filter((q) => [...df.keys()].some((t) => near(q, t)));
  if (!known.length) return [];
  // Palavra que a base desconhece pesa menos, mas pesa: "preço do PETG" não é "temperatura do PETG".
  const total = asked.reduce((s, q) => s + (known.includes(q) ? idf(q) : 0.75 * Math.log(1 + docs.length)), 0);
  const hits = docs.map(({ a, ways }) => {
    let best = 0;
    for (const way of ways) {
      const matched = asked.filter((q) => way.some((t) => near(q, t)));
      if (!matched.length) continue;
      const cover = matched.reduce((s, q) => s + idf(q), 0) / total;
      const wayTotal = way.reduce((s, t) => s + idf(t), 0);
      const precision = way.filter((t) => asked.some((q) => near(q, t))).reduce((s, t) => s + idf(t), 0) / wayTotal;
      best = Math.max(best, 0.65 * cover + 0.35 * precision);
    }
    return { answer: a, score: best };
  });
  return hits
    .filter((h) => h.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}

/** Acima disto responde direto; entre os dois, oferece as mais parecidas. */
export const SURE = 0.62;
export const MAYBE = 0.4;

/** Uma resposta quando há certeza; até três parecidas quando há dúvida. */
export function pickAnswers<T extends SearchableAnswer>(answers: T[], text: string): { sure: boolean; answers: T[] } {
  const all = searchAnswers(answers, text).filter((h) => h.score >= MAYBE);
  const hits = all.filter((h) => h.score >= all[0]!.score - 0.15);
  const [first, second] = hits;
  if (!first) return { sure: false, answers: [] };
  if (first.score >= SURE && first.score - (second?.score ?? 0) >= 0.05) return { sure: true, answers: [first.answer] };
  return { sure: first.score >= SURE, answers: hits.map((h) => h.answer) };
}

/** Produtos cujo nome tem a maior parte do que o cliente escreveu. */
export function matchProducts<T extends { title?: string | null }>(products: T[], text: string, limit = 3): T[] {
  const asked = terms(text);
  if (!asked.length) return [];
  return products
    .map((p) => {
      const title = terms(p.title ?? '');
      return { p, hits: asked.filter((q) => title.some((t) => near(q, t))).length, extra: title.length };
    })
    .filter((x) => x.hits / asked.length >= 0.6)
    .sort((a, b) => b.hits - a.hits || a.extra - b.extra)
    .slice(0, limit)
    .map((x) => x.p);
}
