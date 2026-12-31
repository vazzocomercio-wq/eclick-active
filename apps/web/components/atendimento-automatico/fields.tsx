'use client';

import { useId, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { BellRing, Kanban, Plus, Tag, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { FlowAction, FlowOptions, FlowStep } from '@/lib/api/chat-flows';
import { cn } from '@/lib/utils';

export const newId = () => Math.random().toString(36).slice(2, 10);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'h-10 w-full rounded-md border border-input bg-background px-3 text-sm',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50',
        checked ? 'bg-accent' : 'bg-muted-foreground/40',
      )}
    >
      <span
        className={cn(
          'absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-background transition-transform',
          checked && 'translate-x-4',
        )}
      />
    </button>
  );
}

/** Palavras em etiquetas: Enter ou vírgula adiciona. */
export function WordsInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  label: string;
}) {
  const [text, setText] = useState('');
  const add = (raw: string) => {
    const words = raw.split(',').map((w) => w.trim()).filter((w) => w && !value.includes(w));
    if (words.length) onChange([...value, ...new Set(words)]);
    setText('');
  };
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring">
      {value.map((w) => (
        <span key={w} className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-xs">
          {w}
          <button
            type="button"
            aria-label={`Remover ${w}`}
            onClick={() => onChange(value.filter((x) => x !== w))}
            className="rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        aria-label={label}
        value={text}
        placeholder={value.length ? '' : placeholder}
        onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(text);
          } else if (e.key === 'Backspace' && !text) onChange(value.slice(0, -1));
        }}
        onBlur={() => add(text)}
        className="min-w-32 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

/** Escolhe para onde ir, ou cria o passo na hora. */
export function StepSelect({
  value,
  steps,
  onChange,
  onCreate,
  endLabel,
  label,
}: {
  value: string | null | undefined;
  steps: FlowStep[];
  onChange: (id: string | null) => void;
  onCreate: (kind: FlowStep['kind']) => string;
  endLabel: string;
  label: string;
}) {
  const missing = !!value && !steps.some((s) => s.id === value);
  return (
    <Select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => {
        const v = e.target.value;
        onChange(v.startsWith('+') ? onCreate(v.slice(1) as FlowStep['kind']) : v || null);
      }}
      className={cn(missing && 'border-destructive')}
    >
      <option value="">{endLabel}</option>
      {missing && <option value={value}>Passo apagado: escolha outro</option>}
      <optgroup label="Ir para">
        {steps.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name || 'Sem nome'}
          </option>
        ))}
      </optgroup>
      <optgroup label="Criar novo">
        <option value="+question">+ Nova pergunta</option>
        <option value="+message">+ Nova mensagem</option>
        <option value="+menu">+ Novo menu</option>
      </optgroup>
    </Select>
  );
}

const ACTIONS = {
  create_deal: { icon: Kanban, label: 'Criar cartão no funil' },
  add_tag: { icon: Tag, label: 'Colocar etiqueta' },
  notify_team: { icon: BellRing, label: 'Avisar a equipe' },
  handoff: { icon: UserRound, label: 'Passar para a equipe e parar o robô' },
} as const;

export function describeAction(a: FlowAction): string {
  if (a.type === 'add_tag') return `Etiqueta: ${a.tag}`;
  if (a.type === 'notify_team') return `Avisa: ${a.message || 'equipe'}`;
  return a.type === 'create_deal' ? 'Cria cartão no funil' : 'Passa para a equipe';
}

export function ActionsEditor({
  value,
  onChange,
  options,
}: {
  value: FlowAction[];
  onChange: (v: FlowAction[]) => void;
  options: FlowOptions;
}) {
  const listId = useId();
  const set = (i: number, a: FlowAction) => onChange(value.map((x, j) => (j === i ? a : x)));
  const create = (type: FlowAction['type']): FlowAction => {
    if (type === 'create_deal') {
      const p = options.pipelines[0];
      return { type, pipeline_id: p?.id ?? '', stage_id: p?.stages[0]?.id ?? '' };
    }
    if (type === 'add_tag') return { type, tag: '' };
    if (type === 'notify_team') return { type, message: '' };
    return { type };
  };
  const free = (Object.keys(ACTIONS) as FlowAction['type'][]).filter(
    (t) => t === 'add_tag' || !value.some((a) => a.type === t),
  );
  return (
    <div className="flex flex-col gap-2" aria-labelledby={listId}>
      <span id={listId} className="text-xs font-medium">
        O que o sistema faz neste ponto
      </span>
      {value.map((a, i) => {
        const { icon: Icon, label } = ACTIONS[a.type];
        const stages = a.type === 'create_deal' ? options.pipelines.find((p) => p.id === a.pipeline_id)?.stages : null;
        return (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2">
            <Icon className="h-4 w-4 shrink-0 text-primary" />
            <span className="text-sm">{label}</span>
            <div className="flex min-w-48 flex-1 gap-2">
              {a.type === 'create_deal' && (
                <>
                  <Select
                    aria-label="Funil"
                    className="h-9"
                    value={a.pipeline_id}
                    onChange={(e) => {
                      const p = options.pipelines.find((x) => x.id === e.target.value);
                      set(i, { ...a, pipeline_id: e.target.value, stage_id: p?.stages[0]?.id ?? '' });
                    }}
                  >
                    {!stages && <option value={a.pipeline_id}>Escolha o funil</option>}
                    {options.pipelines.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Etapa"
                    className="h-9"
                    value={a.stage_id}
                    onChange={(e) => set(i, { ...a, stage_id: e.target.value })}
                  >
                    {(stages ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </>
              )}
              {a.type === 'add_tag' && (
                <Input
                  aria-label="Etiqueta"
                  className="h-9"
                  value={a.tag}
                  placeholder="Ex.: farm"
                  onChange={(e) => set(i, { ...a, tag: e.target.value })}
                />
              )}
              {a.type === 'notify_team' && (
                <Input
                  aria-label="Texto do aviso"
                  className="h-9"
                  value={a.message}
                  placeholder="Ex.: Quer revender"
                  onChange={(e) => set(i, { ...a, message: e.target.value })}
                />
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={`Remover: ${label}`}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <X />
            </Button>
          </div>
        );
      })}
      {free.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {free.map((t) => (
            <Button
              key={t}
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => onChange([...value, create(t)])}
            >
              <Plus className="!size-3" />
              {ACTIONS[t].label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
