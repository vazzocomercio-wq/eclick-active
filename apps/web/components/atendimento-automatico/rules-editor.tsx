'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { FlowConfig } from '@/lib/api/chat-flows';
import { Field, Switch, WordsInput } from './fields';

type Props = { config: FlowConfig; onChange: (update: (c: FlowConfig) => FlowConfig) => void };

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-b border-border pb-6 last:border-0">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function NumberField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <Field label={label} hint={hint}>
      <Input
        type="number"
        className="max-w-28 tabular-nums"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
      />
    </Field>
  );
}

export function RulesEditor({ config, onChange }: Props) {
  const handoff = (p: Partial<FlowConfig['handoff']>) => onChange((c) => ({ ...c, handoff: { ...c.handoff, ...p } }));
  const fallback = (p: Partial<FlowConfig['fallback']>) => onChange((c) => ({ ...c, fallback: { ...c.fallback, ...p } }));
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Block title="Começo da conversa">
        <Field label="Saudação" hint="Enviada junto com o primeiro passo do roteiro. Se o cliente já disser o que quer, o robô pula direto para o assunto.">
          <Textarea rows={2} value={config.greeting} onChange={(e) => onChange((c) => ({ ...c, greeting: e.target.value }))} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            label="Esperar antes de responder (segundos)"
            hint="Junta mensagens mandadas em sequência."
            min={0}
            max={30}
            value={config.delay_seconds}
            onChange={(delay_seconds) => onChange((c) => ({ ...c, delay_seconds }))}
          />
          <NumberField
            label="Recomeçar depois de (horas)"
            hint="Sem conversa por esse tempo, o robô volta à saudação."
            min={1}
            max={720}
            value={config.reset_hours}
            onChange={(reset_hours) => onChange((c) => ({ ...c, reset_hours }))}
          />
        </div>
      </Block>
      <Block title="Quando não entender">
        <Field label="Resposta" hint="O menu é repetido logo abaixo.">
          <Textarea rows={2} value={config.fallback.text} onChange={(e) => fallback({ text: e.target.value })} />
        </Field>
        <NumberField
          label="Chamar a equipe depois de quantas vezes"
          min={1}
          max={10}
          value={config.fallback.max_misses}
          onChange={(max_misses) => fallback({ max_misses })}
        />
        <Field label="Resposta para foto, áudio ou arquivo fora de hora" hint="Durante uma pergunta do roteiro, a foto vale como resposta.">
          <Textarea rows={2} value={config.media_text} onChange={(e) => onChange((c) => ({ ...c, media_text: e.target.value }))} />
        </Field>
      </Block>
      <Block title="Passar para a equipe">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium">Palavras que chamam uma pessoa</span>
          <WordsInput label="Palavras que chamam uma pessoa" value={config.handoff.keywords} onChange={(keywords) => handoff({ keywords })} />
        </div>
        <Field label="Aviso no horário de atendimento">
          <Textarea rows={2} value={config.handoff.text} onChange={(e) => handoff({ text: e.target.value })} />
        </Field>
        <Field label="Aviso fora do horário" hint="O horário é o que está em Configurações. Com ele desligado, vale sempre o aviso acima.">
          <Textarea rows={2} value={config.handoff.off_hours_text} onChange={(e) => handoff({ off_hours_text: e.target.value })} />
        </Field>
        <NumberField
          label="Robô calado por (horas)"
          hint="Conta desde a última resposta da equipe, pelo painel ou pelo celular. O cliente pode escrever “menu” para voltar ao robô."
          min={1}
          max={168}
          value={config.handoff.pause_hours}
          onChange={(pause_hours) => handoff({ pause_hours })}
        />
      </Block>
    </div>
  );
}

export function AiEditor({ config, onChange }: Props) {
  const ai = (p: Partial<FlowConfig['ai']>) => onChange((c) => ({ ...c, ai: { ...c.ai, ...p } }));
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex items-start gap-4">
        <Switch label="Usar IA no que o roteiro não entender" checked={config.ai.enabled} onChange={(enabled) => ai({ enabled })} />
        <div>
          <p className="text-sm font-medium">Usar IA no que o roteiro não entender</p>
          <p className="mt-1 text-sm text-muted-foreground">
            O menu e os gatilhos continuam sem IA. Ela só entra quando nada combinou, e cada resposta dela é cobrada na{' '}
            <Link href="/configuracoes" className="text-primary underline-offset-4 hover:underline">
              chave de IA da empresa
            </Link>
            .
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5 rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
        <li>Ela só lê a conversa e escreve uma resposta. Não tem acesso a pedidos, estoque, cadastros nem configurações.</li>
        <li>Se ela não souber, falhar ou usar uma palavra proibida, o roteiro continua como se ela não existisse.</li>
      </ul>
      <Field label="O que ela pode informar" hint="Ela é instruída a responder só com o que estiver aqui e nos gatilhos.">
        <Textarea rows={10} value={config.ai.instructions} onChange={(e) => ai({ instructions: e.target.value })} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium">Palavras proibidas</span>
        <WordsInput label="Palavras proibidas" value={config.ai.forbidden_words} onChange={(forbidden_words) => ai({ forbidden_words })} />
        <span className="text-xs text-muted-foreground">Resposta com uma delas nunca é enviada.</span>
      </div>
    </div>
  );
}
