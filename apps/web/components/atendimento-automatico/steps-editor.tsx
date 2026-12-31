'use client';

import type { ReactNode } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Flag, GripVertical, HelpCircle, ListOrdered, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { FlowConfig, FlowOption, FlowOptions, FlowStep } from '@/lib/api/chat-flows';
import { cn } from '@/lib/utils';
import { ActionsEditor, Field, Select, StepSelect, WordsInput, newId } from './fields';

const KIND = {
  menu: { icon: ListOrdered, label: 'Menu', help: 'A pessoa escolhe uma opção pelo número.' },
  question: { icon: HelpCircle, label: 'Pergunta', help: 'A pessoa responde e a resposta fica guardada.' },
  message: { icon: MessageSquare, label: 'Mensagem', help: 'Só avisa e segue em frente.' },
} as const;

export function createStep(kind: FlowStep['kind']): FlowStep {
  const id = newId();
  const name = { menu: 'Novo menu', question: 'Nova pergunta', message: 'Nova mensagem' }[kind];
  const base = { id, name, kind, text: '', actions: [] };
  if (kind === 'menu') return { ...base, options: [{ label: '', keywords: [], next: null }] };
  if (kind === 'question') return { ...base, save_as: `r_${id}`, validation: 'any', invalid_text: '', next: null };
  return { ...base, next: null };
}

function Sortable({ id, label, children }: { id: string; label: string; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && 'relative z-10 opacity-80')}
    >
      {children(
        <button
          type="button"
          aria-label={`Arrastar ${label}`}
          className="cursor-grab touch-none rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>,
      )}
    </div>
  );
}

function SortableArea({ ids, onMove, children }: { ids: string[]; onMove: (from: number, to: number) => void; children: ReactNode }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const end = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onMove(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

export function StepsEditor({
  config,
  onChange,
  options,
  selected,
  onSelect,
}: {
  config: FlowConfig;
  onChange: (update: (c: FlowConfig) => FlowConfig) => void;
  options: FlowOptions;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const step = config.steps.find((s) => s.id === selected) ?? config.steps[0];
  const patch = (p: Partial<FlowStep>) =>
    onChange((c) => ({ ...c, steps: c.steps.map((s) => (s.id === step?.id ? { ...s, ...p } : s)) }));
  const add = (kind: FlowStep['kind']) => {
    const s = createStep(kind);
    onChange((c) => ({ ...c, steps: [...c.steps, s], start_step: c.start_step || s.id }));
    return s.id;
  };
  const arrivals = (id: string) => {
    const from: string[] = [];
    for (const s of config.steps) {
      if (s.kind === 'menu') s.options?.forEach((o) => o.next === id && from.push(`${s.name} › ${o.label}`));
      else if (s.next === id) from.push(s.name);
    }
    config.triggers.forEach((t) => t.then === 'goto' && t.next === id && from.push(`gatilho ${t.name}`));
    return from;
  };
  const from = step ? arrivals(step.id) : [];
  const isStart = step?.id === config.start_step;

  return (
    <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Passos do roteiro" className="flex flex-col gap-1">
        <SortableArea
          ids={config.steps.map((s) => s.id)}
          onMove={(a, b) => onChange((c) => ({ ...c, steps: arrayMove(c.steps, a, b) }))}
        >
          {config.steps.map((s) => {
            const Icon = KIND[s.kind].icon;
            const orphan = s.id !== config.start_step && !arrivals(s.id).length;
            return (
              <Sortable key={s.id} id={s.id} label={s.name}>
                {(handle) => (
                  <div
                    className={cn(
                      'flex items-center gap-1.5 rounded-md border border-transparent pl-1 pr-2 transition-colors hover:bg-secondary',
                      s.id === step?.id && 'border-border bg-secondary',
                    )}
                  >
                    {handle}
                    <button
                      type="button"
                      onClick={() => onSelect(s.id)}
                      aria-current={s.id === step?.id}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className={cn('truncate', orphan && 'text-muted-foreground')} title={orphan ? 'Nada leva a este passo' : undefined}>
                        {s.name || 'Sem nome'}
                      </span>
                      {s.id === config.start_step && <Flag className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" aria-label="Primeiro passo" />}
                    </button>
                  </div>
                )}
              </Sortable>
            );
          })}
        </SortableArea>
        <div className="mt-2 flex flex-col gap-1">
          {(['question', 'message', 'menu'] as const).map((k) => (
            <Button key={k} type="button" variant="ghost" size="sm" className="justify-start text-xs" onClick={() => onSelect(add(k))}>
              <Plus className="!size-3.5" /> {{ question: 'Nova pergunta', message: 'Nova mensagem', menu: 'Novo menu' }[k]}
            </Button>
          ))}
        </div>
      </nav>

      {step ? (
        <section className="flex min-w-0 flex-col gap-4" key={step.id}>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-40 flex-1">
              <Field label="Nome do passo" hint={KIND[step.kind].help}>
                <Input value={step.name} onChange={(e) => patch({ name: e.target.value })} />
              </Field>
            </div>
            <div className="mb-6 flex gap-2">
              {!isStart && (
                <Button type="button" variant="outline" size="sm" onClick={() => onChange((c) => ({ ...c, start_step: step.id }))}>
                  <Flag /> Começar por aqui
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isStart}
                title={isStart ? 'O primeiro passo não pode ser apagado' : undefined}
                onClick={() => {
                  onChange((c) => ({ ...c, steps: c.steps.filter((s) => s.id !== step.id) }));
                  onSelect(config.start_step);
                }}
              >
                <Trash2 /> Apagar
              </Button>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {isStart
              ? 'Aparece logo depois da saudação.'
              : from.length
                ? `Chega aqui por: ${from.join(', ')}.`
                : 'Nenhum caminho leva a este passo ainda.'}
          </p>

          <Field label="Texto enviado" hint="Use *asteriscos* para negrito e {{nome}} para o primeiro nome do cliente.">
            <Textarea rows={3} value={step.text} onChange={(e) => patch({ text: e.target.value })} />
          </Field>

          {step.kind === 'menu' && <OptionsEditor step={step} steps={config.steps} onChange={(o) => patch({ options: o })} onCreate={add} />}

          {step.kind === 'question' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Aceita como resposta">
                <Select
                  value={step.lookup === 'order' ? 'order' : step.validation}
                  onChange={(e) =>
                    patch(
                      e.target.value === 'order'
                        ? { lookup: 'order', validation: 'any' }
                        : { lookup: null, validation: e.target.value as FlowStep['validation'] },
                    )
                  }
                >
                  <option value="any">Qualquer texto ou foto</option>
                  <option value="number">Precisa ter um número</option>
                  <option value="email">E-mail</option>
                  <option value="order">Número do pedido (consulta e informa a situação)</option>
                </Select>
              </Field>
              {(step.lookup === 'order' || step.validation !== 'any') && (
                <Field
                  label={step.lookup === 'order' ? 'Se não achar o pedido' : 'Se vier em outro formato'}
                  hint={step.lookup === 'order' ? 'Depois de algumas tentativas, chama a equipe.' : 'Insiste duas vezes e depois aceita.'}
                >
                  <Input
                    value={step.invalid_text ?? ''}
                    placeholder="Ex.: Pode mandar só o número?"
                    onChange={(e) => patch({ invalid_text: e.target.value })}
                  />
                </Field>
              )}
            </div>
          )}

          {step.kind !== 'menu' && !step.actions?.some((a) => a.type === 'handoff') && (
            <Field label="Depois disso">
              <StepSelect
                label="Próximo passo"
                value={step.next}
                steps={config.steps.filter((s) => s.id !== step.id)}
                onChange={(next) => patch({ next })}
                onCreate={add}
                endLabel="Terminar a conversa"
              />
            </Field>
          )}

          <ActionsEditor value={step.actions ?? []} onChange={(actions) => patch({ actions })} options={options} />
        </section>
      ) : (
        <p className="py-12 text-center text-sm text-muted-foreground">Crie o primeiro passo ao lado.</p>
      )}
    </div>
  );
}

function OptionsEditor({
  step,
  steps,
  onChange,
  onCreate,
}: {
  step: FlowStep;
  steps: FlowStep[];
  onChange: (o: FlowOption[]) => void;
  onCreate: (kind: FlowStep['kind']) => string;
}) {
  const list = step.options ?? [];
  const set = (i: number, p: Partial<FlowOption>) => onChange(list.map((o, j) => (j === i ? { ...o, ...p } : o)));
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium">Opções</span>
      <SortableArea ids={list.map((_, i) => `o${i}`)} onMove={(a, b) => onChange(arrayMove(list, a, b))}>
        {list.map((o, i) => (
          <Sortable key={i} id={`o${i}`} label={`opção ${i + 1}`}>
            {(handle) => (
              <div className="mb-2 flex gap-3 rounded-md border border-border bg-card p-3">
                <div className="flex flex-col items-center gap-2 pt-2">
                  <span className="text-sm font-semibold tabular-nums text-primary">{i + 1}</span>
                  {handle}
                </div>
                <div className="grid min-w-0 flex-1 gap-2 lg:grid-cols-2">
                  <Input aria-label={`Texto da opção ${i + 1}`} value={o.label} placeholder="Texto da opção" onChange={(e) => set(i, { label: e.target.value })} />
                  <StepSelect
                    label={`Destino da opção ${i + 1}`}
                    value={o.next}
                    steps={steps.filter((s) => s.id !== step.id)}
                    onChange={(next) => set(i, { next })}
                    onCreate={onCreate}
                    endLabel="Escolha para onde vai"
                  />
                  <div className="lg:col-span-2">
                    <WordsInput
                      label={`Palavras da opção ${i + 1}`}
                      value={o.keywords}
                      onChange={(keywords) => set(i, { keywords })}
                      placeholder="Palavras que também escolhem esta opção (Enter adiciona)"
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={`Apagar opção ${i + 1}`}
                  onClick={() => onChange(list.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              </div>
            )}
          </Sortable>
        ))}
      </SortableArea>
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onChange([...list, { label: '', keywords: [], next: null }])}>
        <Plus /> Adicionar opção
      </Button>
    </div>
  );
}
