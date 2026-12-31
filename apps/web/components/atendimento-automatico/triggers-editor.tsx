'use client';

import { useState } from 'react';
import { ChevronDown, Plus, Search, Trash2, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { FlowConfig, FlowOptions, FlowTrigger } from '@/lib/api/chat-flows';
import { cn } from '@/lib/utils';
import { ActionsEditor, Field, Select, StepSelect, Switch, WordsInput, newId } from './fields';
import { createStep } from './steps-editor';

export const createTrigger = (phrase = ''): FlowTrigger => ({
  id: newId(),
  name: phrase.slice(0, 40) || 'Novo gatilho',
  phrases: phrase ? [phrase] : [],
  match: 'contains',
  reply: '',
  interrupt: true,
  then: 'resume',
  next: null,
  actions: [],
});

export function TriggersEditor({
  config,
  onChange,
  options,
  open,
  onOpen,
}: {
  config: FlowConfig;
  onChange: (update: (c: FlowConfig) => FlowConfig) => void;
  options: FlowOptions;
  open: string | null;
  onOpen: (id: string | null) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const list = config.triggers.filter(
    (t) => !term || [t.name, t.reply, ...t.phrases].some((x) => x.toLowerCase().includes(term)),
  );
  const patch = (id: string, p: Partial<FlowTrigger>) =>
    onChange((c) => ({ ...c, triggers: c.triggers.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
  const add = () => {
    const t = createTrigger();
    onChange((c) => ({ ...c, triggers: [t, ...c.triggers] }));
    setSearch('');
    onOpen(t.id);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-60 flex-1 text-sm text-muted-foreground">
          Quando o cliente escrever uma destas palavras, em qualquer ponto da conversa, o robô responde na hora.
        </p>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input aria-label="Buscar gatilho" className="h-9 w-48 pl-9" placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Button size="sm" onClick={add}>
          <Plus /> Novo gatilho
        </Button>
      </div>

      {!list.length && (
        <div className="rounded-md border border-dashed border-border py-12 text-center">
          <Zap className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
          <p className="text-sm">{term ? 'Nenhum gatilho com essa busca.' : 'Nenhum gatilho ainda.'}</p>
          {!term && <p className="mt-1 text-xs text-muted-foreground">Comece pela pergunta que seus clientes mais fazem, como preço ou entrega.</p>}
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {list.map((t) => {
          const expanded = open === t.id;
          return (
            <li key={t.id} className="rounded-md border border-border bg-card">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onOpen(expanded ? null : t.id)}
                className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{t.name || 'Sem nome'}</div>
                  <div className="truncate text-xs text-muted-foreground">{t.phrases.join(', ') || 'Sem palavras'}</div>
                </div>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
              </button>
              {expanded && (
                <div className="flex flex-col gap-4 border-t border-border p-4">
                  <Field label="Nome (só você vê)">
                    <Input value={t.name} onChange={(e) => patch(t.id, { name: e.target.value })} />
                  </Field>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium">Quando o cliente escrever</span>
                    <WordsInput
                      label="Palavras do gatilho"
                      value={t.phrases}
                      onChange={(phrases) => patch(t.id, { phrases })}
                      placeholder="Ex.: preço, quanto custa (Enter adiciona)"
                    />
                    <span className="text-xs text-muted-foreground">Acentos e maiúsculas não fazem diferença.</span>
                  </div>
                  <Field label="Como comparar">
                    <Select value={t.match} onChange={(e) => patch(t.id, { match: e.target.value as FlowTrigger['match'] })}>
                      <option value="contains">A mensagem contém uma das palavras</option>
                      <option value="exact">A mensagem é só isso, sem mais nada</option>
                    </Select>
                  </Field>
                  <Field label="O robô responde">
                    <Textarea rows={3} value={t.reply} onChange={(e) => patch(t.id, { reply: e.target.value })} />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Depois de responder">
                      <Select value={t.then} onChange={(e) => patch(t.id, { then: e.target.value as FlowTrigger['then'] })}>
                        <option value="resume">Volta para onde a conversa estava</option>
                        <option value="wait">Só espera o cliente</option>
                        <option value="goto">Vai para um passo do roteiro</option>
                      </Select>
                    </Field>
                    {t.then === 'goto' && (
                      <Field label="Qual passo">
                        <StepSelect
                          label="Passo de destino"
                          value={t.next}
                          steps={config.steps}
                          onChange={(next) => patch(t.id, { next })}
                          onCreate={(kind) => {
                            const s = createStep(kind);
                            onChange((c) => ({ ...c, steps: [...c.steps, s] }));
                            return s.id;
                          }}
                          endLabel="Escolha o passo"
                        />
                      </Field>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <Switch label="Responder no meio de uma pergunta" checked={t.interrupt} onChange={(interrupt) => patch(t.id, { interrupt })} />
                    <span className="text-sm">Responder mesmo no meio de uma pergunta do roteiro</span>
                  </div>
                  <ActionsEditor value={t.actions ?? []} onChange={(actions) => patch(t.id, { actions })} options={options} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => onChange((c) => ({ ...c, triggers: c.triggers.filter((x) => x.id !== t.id) }))}
                  >
                    <Trash2 /> Apagar gatilho
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
