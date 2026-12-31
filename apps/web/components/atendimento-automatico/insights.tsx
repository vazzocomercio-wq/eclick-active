'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BookOpen, Check, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { chatFlowsApi, type FlowConfig, type FlowInsights } from '@/lib/api/chat-flows';
import { formatRelativeTime } from '@/lib/format';

function Ranking({ title, rows, empty }: { title: string; rows: Array<{ label: string; total: number }>; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {!rows.length && <p className="text-sm text-muted-foreground">{empty}</p>}
      <ul className="flex flex-col gap-2.5">
        {rows.slice(0, 8).map((r) => (
          <li key={r.label} className="text-sm">
            <div className="mb-1 flex justify-between gap-3">
              <span className="truncate">{r.label}</span>
              <span className="tabular-nums text-muted-foreground">{r.total}</span>
            </div>
            <div className="h-1.5 rounded-full bg-secondary">
              <div className="h-full rounded-full bg-primary" style={{ width: `${(r.total / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Insights({ flowId, config, onTeach, onAnswer }: { flowId: string; config: FlowConfig; onTeach: (phrase: string) => void; onAnswer: (phrase: string) => Promise<boolean> }) {
  const [data, setData] = useState<FlowInsights | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setData(await chatFlowsApi.insights(flowId));
    } catch {
      setFailed(true);
    }
  }, [flowId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed)
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Não consegui carregar os resultados.{' '}
        <Button variant="link" className="h-auto p-0" onClick={load}>
          Tentar de novo
        </Button>
      </div>
    );
  if (!data)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-20" />
        <Skeleton className="h-48" />
      </div>
    );

  const resolve = async (id: string) => {
    const before = data;
    setData({ ...data, unmatched: data.unmatched.filter((u) => u.id !== id) });
    try {
      await chatFlowsApi.resolveUnmatched(id);
    } catch {
      setData(before);
      toast.error('Não consegui tirar da lista. Tente de novo.');
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <dl className="grid grid-cols-2 divide-x sm:grid-cols-3 xl:grid-cols-6 divide-border rounded-lg border border-border bg-card">
        {[
          ['Conversas atendidas', data.started],
          ['Passadas para a equipe', data.handoffs],
          ['Não entendeu', data.not_understood],
          ['Dúvidas respondidas', data.answered],
          ['Disseram que ajudou', `${data.helped} de ${data.helped + data.not_helped}`],
          ['Pedidos consultados', data.orders],
        ].map(([label, value]) => (
          <div key={label} className="px-4 py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="-mt-6 text-xs text-muted-foreground">Últimos 30 dias.</p>

      <section>
        <h2 className="mb-1 text-sm font-semibold">O que ele não entendeu</h2>
        <p className="mb-3 text-sm text-muted-foreground">Crie uma resposta na base ou um gatilho, e ele passa a responder.</p>
        {!data.unmatched.length && <p className="rounded-md border border-dashed border-border py-8 text-center text-sm text-muted-foreground">Nada pendente por aqui.</p>}
        <ul className="divide-y divide-border">
          {data.unmatched.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-48 flex-1">
                <p className="break-words text-sm">{u.text}</p>
                <p className="text-xs text-muted-foreground">
                  {formatRelativeTime(u.created_at)}
                  {u.conversation_id && (
                    <>
                      {' · '}
                      <Link className="text-primary hover:underline" href={`/conversas?id=${u.conversation_id}`}>
                        ver conversa
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={async () => (await onAnswer(u.text)) && resolve(u.id)}>
                <BookOpen /> Criar resposta
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onTeach(u.text);
                  void resolve(u.id);
                }}
              >
                <Zap /> Criar gatilho
              </Button>
              <Button size="sm" variant="ghost" onClick={() => resolve(u.id)}>
                <Check /> Dispensar
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-8 md:grid-cols-2">
        <Ranking title="Opções mais escolhidas" rows={data.options.map((o) => ({ label: o.ref, total: o.total }))} empty="Ninguém escolheu uma opção ainda." />
        <Ranking
          title="Gatilhos mais usados"
          rows={data.triggers.map((t) => ({ label: config.triggers.find((x) => x.id === t.ref)?.name ?? 'Gatilho apagado', total: t.total }))}
          empty="Nenhum gatilho disparou ainda."
        />
      </div>
    </div>
  );
}
