'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bot, Check, Copy, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Select, Switch } from '@/components/atendimento-automatico/fields';
import { Insights } from '@/components/atendimento-automatico/insights';
import { Knowledge } from '@/components/atendimento-automatico/knowledge';
import { AiEditor, RulesEditor } from '@/components/atendimento-automatico/rules-editor';
import { Simulator } from '@/components/atendimento-automatico/simulator';
import { StepsEditor } from '@/components/atendimento-automatico/steps-editor';
import { TriggersEditor, createTrigger } from '@/components/atendimento-automatico/triggers-editor';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-provider';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { chatFlowsApi, type ChatFlow, type ChatFlowSummary, type FlowConfig, type FlowOptions } from '@/lib/api/chat-flows';
import { ApiError } from '@/lib/api/client';
import { cn } from '@/lib/utils';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');

export default function AtendimentoAutomaticoPage() {
  const confirm = useConfirm();
  const [flows, setFlows] = useState<ChatFlowSummary[] | null>(null);
  const [options, setOptions] = useState<FlowOptions>({ channels: [], pipelines: [] });
  const [flow, setFlow] = useState<ChatFlow | null>(null);
  const [draft, setDraft] = useState<FlowConfig | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'saved' | 'pending' | 'failed'>('saved');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('roteiro');
  const [step, setStep] = useState<string | null>(null);
  const [trigger, setTrigger] = useState<string | null>(null);

  const [answer, setAnswer] = useState<string | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsaved = useRef<{ id: string; draft?: FlowConfig; name?: string } | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));

  const show = useCallback((f: ChatFlow) => {
    setFlow(f);
    setDraft(f.draft);
    setName(f.name);
    setSaving('saved');
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, opts] = await Promise.all([chatFlowsApi.list(), chatFlowsApi.options()]);
      setOptions(opts);
      setFlows(list);
      const first = list.find((f) => f.is_active) ?? list[0];
      if (first) show(await chatFlowsApi.get(first.id));
    } catch (e) {
      setError(message(e));
    }
  }, [show]);
  useEffect(() => {
    void load();
  }, [load]);

  /** Grava o que estiver pendente, uma gravação por vez. true = está tudo salvo. */
  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    chain.current = chain.current.then(async () => {
      const next = unsaved.current;
      if (!next) return true;
      unsaved.current = null;
      try {
        const { id, ...body } = next;
        const saved = await chatFlowsApi.update(id, body);
        setFlow((f) => (f?.id === id ? saved : f));
        setFlows((l) => l?.map((x) => (x.id === id ? { ...x, name: saved.name } : x)) ?? l);
        if (!unsaved.current) setSaving('saved');
        return true;
      } catch (e) {
        const newer = unsaved.current as typeof next | null;
        unsaved.current = { ...next, ...newer, id: next.id };
        setSaving('failed');
        toast.error(`Não consegui salvar: ${message(e)}`);
        return false;
      }
    });
    return chain.current;
  }, []);

  const queue = useCallback(
    (id: string, p: { draft?: FlowConfig; name?: string }) => {
      unsaved.current = { ...(unsaved.current ?? {}), ...p, id };
      setSaving('pending');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 800);
    },
    [flush],
  );

  const latest = useRef<FlowConfig | null>(null);
  latest.current = draft;
  const change = useCallback(
    (update: (c: FlowConfig) => FlowConfig) => {
      if (!latest.current || !flow) return;
      latest.current = update(latest.current);
      setDraft(latest.current);
      queue(flow.id, { draft: latest.current });
    },
    [flow, queue],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (unsaved.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      void flush();
    };
  }, [flush]);

  async function act(fn: () => Promise<ChatFlow>, done?: string) {
    setBusy(true);
    try {
      if (!(await flush())) return;
      const f = await fn();
      show(f);
      setFlows((l) => {
        const row = { ...f };
        return l?.some((x) => x.id === f.id) ? l.map((x) => (x.id === f.id ? row : x)) : [...(l ?? []), row];
      });
      if (done) toast.success(done);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!flow || !(await confirm({ title: `Apagar "${flow.name}"?`, description: 'O roteiro e o histórico dele somem de vez.', variant: 'destructive' }))) return;
    setBusy(true);
    try {
      unsaved.current = null;
      await chatFlowsApi.remove(flow.id);
      setFlow(null);
      setDraft(null);
      await load();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="m-auto flex flex-col items-center gap-3 text-center text-sm">
        <p>Não consegui abrir o atendimento automático.</p>
        <p className="text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" onClick={load}>
          Tentar de novo
        </Button>
      </div>
    );

  if (!flows || (flows.length > 0 && !flow))
    return (
      <div className="flex flex-col gap-4 p-6">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-9" />
        <Skeleton className="h-96" />
      </div>
    );

  if (!flow || !draft)
    return (
      <div className="m-auto flex max-w-md flex-col items-center gap-4 p-6 text-center">
        <Bot className="h-8 w-8 text-primary" />
        <h1 className="text-lg font-semibold">Atendimento automático</h1>
        <p className="text-sm text-muted-foreground">
          Monte um menu de perguntas e respostas para o robô atender, qualificar e passar para a equipe. Não usa IA e não tem custo por conversa.
        </p>
        <Button disabled={busy} onClick={() => act(() => chatFlowsApi.create({ name: 'Meu atendimento' }))}>
          <Plus /> Criar com um exemplo pronto
        </Button>
      </div>
    );

  const channel = options.channels.find((c) => c.id === flow.channel_id);
  const changed = JSON.stringify(flow.published) !== JSON.stringify(flow.draft);
  const status = flow.is_active ? 'Atendendo' : flow.published ? 'Desligado' : 'Rascunho';

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-6 py-4">
        <Bot className="h-4 w-4 text-primary" />
        <h1 className="text-lg font-semibold">Atendimento automático</h1>
        <Select
          aria-label="Roteiro"
          className="h-9 w-56"
          value={flow.id}
          disabled={busy}
          onChange={(e) => {
            const id = e.target.value;
            setStep(null);
            setTrigger(null);
            void act(() => chatFlowsApi.get(id));
          }}
        >
          {flows.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Novo roteiro" title="Novo roteiro" disabled={busy} onClick={() => act(() => chatFlowsApi.create({}))}>
          <Plus />
        </Button>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span className={cn('flex items-center gap-1.5 text-xs', saving === 'failed' ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">
            {saving === 'pending' && (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando
              </>
            )}
            {saving === 'saved' && (
              <>
                <Check className="h-3.5 w-3.5" /> Rascunho salvo
              </>
            )}
            {saving === 'failed' && (
              <button type="button" className="underline" onClick={() => void flush()}>
                Não salvou. Tentar de novo
              </button>
            )}
          </span>
          <Button
            size="sm"
            disabled={busy || flow.problems.length > 0 || (saving === 'saved' && !changed)}
            onClick={() => act(() => chatFlowsApi.publish(flow.id), flow.is_active ? 'Publicado. Já vale para os clientes.' : 'Publicado. Ligue o atendimento quando quiser.')}
          >
            <Upload /> {changed || saving !== 'saved' ? 'Publicar mudanças' : 'Publicado'}
          </Button>
          <div className="flex items-center gap-2 border-l border-border pl-3">
            <Switch
              label="Atendimento ligado"
              checked={flow.is_active}
              disabled={busy}
              onChange={async (on) => {
                if (
                  on &&
                  !(await confirm({
                    title: 'Ligar o atendimento?',
                    description: `O robô passa a responder quem escrever para ${channel?.name ?? 'o canal escolhido'}.`,
                    confirmLabel: 'Ligar',
                  }))
                )
                  return;
                void act(() => chatFlowsApi.setActive(flow.id, on), on ? 'Atendimento ligado.' : 'Atendimento desligado.');
              }}
            />
            <span className={cn('text-sm font-medium', flow.is_active ? 'text-accent' : 'text-muted-foreground')}>{status}</span>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto xl:flex-row xl:overflow-hidden">
        <div className="min-w-0 flex-1 px-6 pb-8 pt-3 xl:overflow-y-auto">
          {flow.problems.length > 0 && (
            <div className="mb-3 flex gap-3 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm" role="status">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">Antes de publicar:</p>
                <ul className="mt-1 list-disc pl-4">
                  {flow.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-5">
              <TabsTrigger value="roteiro">Roteiro</TabsTrigger>
              <TabsTrigger value="gatilhos">Gatilhos ({draft.triggers.length})</TabsTrigger>
              <TabsTrigger value="conhecimento">Base de respostas</TabsTrigger>
              <TabsTrigger value="regras">Mensagens e regras</TabsTrigger>
              <TabsTrigger value="ia">IA</TabsTrigger>
              <TabsTrigger value="resultados">Resultados</TabsTrigger>
              <TabsTrigger value="canal">Canal</TabsTrigger>
            </TabsList>
            <TabsContent value="roteiro">
              <StepsEditor config={draft} onChange={change} options={options} selected={step ?? draft.start_step} onSelect={setStep} />
            </TabsContent>
            <TabsContent value="gatilhos">
              <TriggersEditor config={draft} onChange={change} options={options} open={trigger} onOpen={setTrigger} />
            </TabsContent>
            <TabsContent value="conhecimento" unmountOnHide>
              <Knowledge flowId={flow.id} config={draft} onChange={change} open={answer} onOpen={setAnswer} />
            </TabsContent>
            <TabsContent value="regras">
              <RulesEditor config={draft} onChange={change} />
            </TabsContent>
            <TabsContent value="ia">
              <AiEditor config={draft} onChange={change} />
            </TabsContent>
            <TabsContent value="resultados" unmountOnHide>
              <Insights
                flowId={flow.id}
                config={draft}
                onAnswer={async (phrase) => {
                  try {
                    const a = await chatFlowsApi.createAnswer(flow.id, { title: phrase.slice(0, 80), questions: [phrase], status: 'draft' });
                    setAnswer(a.id);
                    setTab('conhecimento');
                    return true;
                  } catch (e) {
                    toast.error(message(e));
                    return false;
                  }
                }}
                onTeach={(phrase) => {
                  const t = createTrigger(phrase);
                  change((c) => ({ ...c, triggers: [t, ...c.triggers] }));
                  setTrigger(t.id);
                  setTab('gatilhos');
                }}
              />
            </TabsContent>
            <TabsContent value="canal">
              <div className="flex max-w-xl flex-col gap-5">
                <Field label="Nome do roteiro">
                  <Input
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (e.target.value.trim()) queue(flow.id, { name: e.target.value });
                    }}
                  />
                </Field>
                <Field label="Onde ele atende" hint={flow.is_active ? 'Desligue o atendimento para trocar o canal.' : 'Só um roteiro pode estar ligado em cada canal.'}>
                  <Select
                    value={flow.channel_id ?? ''}
                    disabled={flow.is_active || busy}
                    onChange={(e) => {
                      const channel_id = e.target.value || null;
                      void act(() => chatFlowsApi.update(flow.id, { channel_id }));
                    }}
                  >
                    <option value="">Escolha o canal</option>
                    {options.channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.status !== 'active' ? ' (desconectado)' : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => act(() => chatFlowsApi.create({ name: `${flow.name} (cópia)`, copy_from: flow.id }), 'Cópia criada.')}>
                    <Copy /> Duplicar
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy || flow.is_active} onClick={remove}>
                    <Trash2 /> Apagar roteiro
                  </Button>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
        <div className="shrink-0 p-6 xl:w-[380px] xl:border-l xl:border-border xl:p-4 xl:pb-20">
          <Simulator flowId={flow.id} config={draft} />
        </div>
      </div>
    </div>
  );
}
