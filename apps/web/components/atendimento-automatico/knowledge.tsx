'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookOpen, ChevronDown, Lightbulb, Plus, Search, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-provider';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { chatFlowsApi, type AnswerInput, type ChatAnswer, type FlowConfig, type Learned } from '@/lib/api/chat-flows';
import { ApiError } from '@/lib/api/client';
import { cn } from '@/lib/utils';
import { Field, Select, Switch, WordsInput } from './fields';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');
const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function Settings({ config, onChange }: { config: FlowConfig; onChange: (update: (c: FlowConfig) => FlowConfig) => void }) {
  const { knowledge, products } = config;
  const setProducts = (p: Partial<FlowConfig['products']>) => onChange((c) => ({ ...c, products: { ...c.products, ...p } }));
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-3">
        <Switch label="Responder com a base" checked={knowledge.enabled} onChange={(enabled) => onChange((c) => ({ ...c, knowledge: { ...c.knowledge, enabled } }))} />
        <span className="text-sm">Responder dúvidas com as respostas publicadas aqui</span>
      </div>
      <div className="flex items-center gap-3">
        <Switch label="Mostrar produtos" checked={products.enabled} onChange={(enabled) => setProducts({ enabled })} />
        <span className="text-sm">Mostrar produtos da loja, com foto e link</span>
      </div>
      {products.enabled && (
        <>
          <div className="flex items-center gap-3">
            <Switch label="Mostrar preço" checked={products.show_price} onChange={(show_price) => setProducts({ show_price })} />
            <span className="text-sm">Mostrar o preço junto</span>
          </div>
          <Field label="Endereço da loja" hint="Vira o link de cada produto. Deixe vazio enquanto a loja não estiver aberta: vai só a foto e o nome.">
            <Input value={products.store_url} placeholder="https://" onChange={(e) => setProducts({ store_url: e.target.value })} />
          </Field>
        </>
      )}
      <p className="text-xs text-muted-foreground">Estas opções valem depois de publicar as mudanças. As respostas abaixo valem em até 1 minuto.</p>
    </section>
  );
}

type Draft = Required<Pick<AnswerInput, 'title' | 'topic' | 'questions' | 'reply' | 'image_urls'>> & { link: string; status: 'draft' | 'published' };

function Editor({ answer, topics, onSave, onRemove }: { answer: ChatAnswer; topics: string[]; onSave: (d: Draft) => Promise<void>; onRemove: () => void }) {
  const [d, setD] = useState<Draft>({
    title: answer.title,
    topic: answer.topic,
    questions: answer.questions,
    reply: answer.reply,
    image_urls: answer.image_urls,
    link: answer.link ?? '',
    status: answer.status,
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const save = async (status: Draft['status']) => {
    setBusy(true);
    await onSave({ ...d, status });
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-4 border-t border-border p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Assunto">
          <Input value={d.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Grupo">
          <Input value={d.topic} list="grupos-da-base" onChange={(e) => set({ topic: e.target.value })} />
        </Field>
        <datalist id="grupos-da-base">
          {topics.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium">Como o cliente pergunta</span>
        <WordsInput label="Jeitos de perguntar" value={d.questions} onChange={(questions) => set({ questions })} placeholder="Escreva um jeito de perguntar (Enter adiciona)" />
        <span className="text-xs text-muted-foreground">Quanto mais jeitos diferentes, mais ele acerta. Não precisa ser igual.</span>
      </div>
      <Field label="Resposta" hint="Use *asteriscos* para negrito.">
        <Textarea rows={8} value={d.reply} onChange={(e) => set({ reply: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Endereço da imagem" hint="Vai antes do texto.">
          <Input value={d.image_urls[0] ?? ''} placeholder="https://" onChange={(e) => set({ image_urls: e.target.value.trim() ? [e.target.value.trim(), ...d.image_urls.slice(1)] : d.image_urls.slice(1) })} />
        </Field>
        <Field label="Link para saber mais">
          <Input value={d.link} placeholder="https://" onChange={(e) => set({ link: e.target.value.trim() })} />
        </Field>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- endereço livre, fora dos domínios do next/image */}
      {d.image_urls[0]?.startsWith('https://') && <img src={d.image_urls[0]} alt="" className="max-h-56 self-start rounded-md border border-border" />}
      {answer.sources.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">De onde veio (só você vê)</summary>
          <ul className="mt-1 break-all pl-4">
            {answer.sources.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || !d.title.trim() || !d.reply.trim()} onClick={() => save('published')}>
          {answer.status === 'published' ? 'Salvar' : 'Salvar e publicar'}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => save('draft')}>
          {answer.status === 'published' ? 'Tirar do ar' : 'Salvar rascunho'}
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={onRemove}>
          <Trash2 /> Apagar
        </Button>
      </div>
    </div>
  );
}

export function Knowledge({
  flowId,
  config,
  onChange,
  open,
  onOpen,
}: {
  flowId: string;
  config: FlowConfig;
  onChange: (update: (c: FlowConfig) => FlowConfig) => void;
  open: string | null;
  onOpen: (id: string | null) => void;
}) {
  const confirm = useConfirm();
  const [answers, setAnswers] = useState<ChatAnswer[] | null>(null);
  const [learned, setLearned] = useState<Learned[]>([]);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [a, l] = await Promise.all([chatFlowsApi.answers(flowId), chatFlowsApi.learned(flowId)]);
      setAnswers(a);
      setLearned(l);
    } catch {
      setFailed(true);
    }
  }, [flowId]);
  useEffect(() => {
    void load();
  }, [load]);
  const loaded = !!answers;
  useEffect(() => {
    if (open && loaded) document.getElementById(`resposta-${open}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, loaded]);

  if (failed)
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Não consegui carregar a base.{' '}
        <Button variant="link" className="h-auto p-0" onClick={load}>
          Tentar de novo
        </Button>
      </div>
    );
  if (!answers)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );

  const topics = [...new Set(answers.map((a) => a.topic).filter(Boolean))].sort();
  const term = plain(search.trim());
  const list = answers.filter((a) => (!topic || a.topic === topic) && (!term || [a.title, a.reply, ...a.questions].some((x) => plain(x).includes(term))));
  const drafts = answers.filter((a) => a.status === 'draft').length;

  const add = async (input: AnswerInput) => {
    try {
      const created = await chatFlowsApi.createAnswer(flowId, input);
      if (input.slug) setLearned((l) => l.filter((x) => x.slug !== input.slug));
      if (input.status === 'ignored') return;
      setAnswers((l) => [{ ...created, used: 0, helped: 0, not_helped: 0 }, ...(l ?? [])]);
      setSearch('');
      setTopic('');
      onOpen(created.id);
    } catch (e) {
      toast.error(message(e));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Settings config={config} onChange={onChange} />

      {learned.length > 0 && (
        <section>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Lightbulb className="h-4 w-4 text-primary" /> A equipe respondeu, o robô pode aprender ({learned.length})
          </h2>
          <p className="mb-2 text-sm text-muted-foreground">Telefones, e-mails e documentos saem do texto. Confira se sobrou nome de cliente antes de publicar.</p>
          <ul className="divide-y divide-border">
            {learned.slice(0, 5).map((l) => (
              <li key={l.slug} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-48 flex-1 text-sm">
                  <p className="break-words font-medium">{l.question}</p>
                  <p className="line-clamp-3 whitespace-pre-wrap break-words text-muted-foreground">{l.reply}</p>
                  <Link className="text-xs text-primary hover:underline" href={`/conversas?id=${l.conversation_id}`}>
                    ver conversa
                  </Link>
                </div>
                <Button size="sm" variant="outline" onClick={() => add({ slug: l.slug, title: l.question.slice(0, 80), questions: [l.question], reply: l.reply, origin: 'equipe', status: 'draft' })}>
                  <Plus /> Virar resposta
                </Button>
                <Button size="sm" variant="ghost" onClick={() => add({ slug: l.slug, title: l.question.slice(0, 80), origin: 'equipe', status: 'ignored' })}>
                  Dispensar
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-40 flex-1 text-sm text-muted-foreground">
            {answers.length - drafts} no ar{drafts > 0 && `, ${drafts} em rascunho`}
          </p>
          <Select aria-label="Grupo" className="h-9 w-48" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">Todos os grupos</option>
            {topics.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input aria-label="Buscar resposta" className="h-9 w-48 pl-9" placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button size="sm" onClick={() => add({ title: 'Nova resposta', topic, status: 'draft' })}>
            <Plus /> Nova resposta
          </Button>
        </div>

        {!list.length && (
          <div className="rounded-md border border-dashed border-border py-12 text-center">
            <BookOpen className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
            <p className="text-sm">{term || topic ? 'Nenhuma resposta com esse filtro.' : 'A base está vazia.'}</p>
            {!term && !topic && <p className="mt-1 text-xs text-muted-foreground">Comece pela dúvida que seus clientes mais repetem.</p>}
          </div>
        )}
        <ul className="flex flex-col gap-2">
          {list.map((a) => {
            const expanded = open === a.id;
            return (
              <li key={a.id} id={`resposta-${a.id}`} className="scroll-m-4 rounded-md border border-border bg-card">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => onOpen(expanded ? null : a.id)}
                  className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{a.title || 'Sem assunto'}</span>
                      {a.status === 'draft' && <span className="shrink-0 rounded-full border border-border px-2 text-xs font-normal text-muted-foreground">Rascunho</span>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{[a.topic, a.questions.slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</div>
                  </div>
                  {a.used > 0 && (
                    <span className="flex shrink-0 items-center gap-3 text-xs tabular-nums text-muted-foreground">
                      <span className="flex items-center gap-1" title="Ajudou">
                        <ThumbsUp className="h-3.5 w-3.5" aria-label="Ajudou" /> {a.helped}
                      </span>
                      <span className={cn('flex items-center gap-1', a.not_helped > a.helped && 'text-destructive')} title="Não ajudou">
                        <ThumbsDown className="h-3.5 w-3.5" aria-label="Não ajudou" /> {a.not_helped}
                      </span>
                    </span>
                  )}
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                </button>
                {expanded && (
                  <Editor
                    answer={a}
                    topics={topics}
                    onSave={async (d) => {
                      try {
                        const saved = await chatFlowsApi.updateAnswer(a.id, { ...d, link: d.link || null });
                        setAnswers((l) => l?.map((x) => (x.id === a.id ? { ...x, ...saved } : x)) ?? l);
                        toast.success(saved.status === 'published' ? 'No ar em até 1 minuto.' : 'Guardado como rascunho.');
                      } catch (e) {
                        toast.error(message(e));
                      }
                    }}
                    onRemove={async () => {
                      if (!(await confirm({ title: `Apagar "${a.title}"?`, description: 'O robô deixa de responder este assunto.', variant: 'destructive' }))) return;
                      try {
                        await chatFlowsApi.removeAnswer(a.id);
                        setAnswers((l) => l?.filter((x) => x.id !== a.id) ?? l);
                      } catch (e) {
                        toast.error(message(e));
                      }
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
