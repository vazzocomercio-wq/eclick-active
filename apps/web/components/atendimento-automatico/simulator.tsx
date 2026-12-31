'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { ImageIcon, RotateCcw, SendHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { chatFlowsApi, type FlowConfig } from '@/lib/api/chat-flows';
import { cn } from '@/lib/utils';
import { Switch, describeAction } from './fields';

type Line = { who: 'cliente' | 'robo' | 'sistema'; text: string; image?: string };

/** *negrito* do WhatsApp. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*\n]+\*)/).map((p, i) => (
        <Fragment key={i}>{/^\*[^*]+\*$/.test(p) ? <strong>{p.slice(1, -1)}</strong> : p}</Fragment>
      ))}
    </>
  );
}

export function Simulator({ flowId, config }: { flowId: string; config: FlowConfig }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [offHours, setOffHours] = useState(false);
  const [name, setName] = useState('João Silva');
  const [busy, setBusy] = useState(false);
  const state = useRef<unknown>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (lines.length) end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines]);

  async function send(message: string | null) {
    if (busy || (message !== null && !message.trim())) return;
    setBusy(true);
    setText('');
    setLines((l) => [...l, { who: 'cliente', text: message ?? 'Foto' }]);
    try {
      const r = await chatFlowsApi.simulate({ flow_id: flowId, draft: config, state: state.current, text: message, off_hours: offHours, name });
      state.current = r.state;
      const extra: Line[] = r.reply
        ? [...(r.images ?? []).map((image): Line => ({ who: 'robo', text: '', image })), { who: 'robo', text: r.reply }]
        : [{ who: 'sistema', text: 'O robô fica calado: a equipe está atendendo.' }];
      const did = [...r.actions.map(describeAction), ...(r.events.some((e) => e.kind === 'handoff') ? ['Passa para a equipe'] : [])];
      if (did.length) extra.push({ who: 'sistema', text: did.join(' · ') });
      if (config.ai.enabled && r.events.some((e) => e.kind === 'unmatched'))
        extra.push({ who: 'sistema', text: 'No atendimento real, a IA tentaria responder aqui.' });
      setLines((l) => [...l, ...extra]);
    } catch {
      setLines((l) => [...l, { who: 'sistema', text: 'Não consegui testar agora. Tente de novo.' }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside aria-label="Testar conversa" className="flex h-full min-h-[420px] flex-col rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Testar conversa</h2>
          <p className="text-xs text-muted-foreground">Nada é enviado nem gravado.</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            state.current = null;
            setLines([]);
          }}
        >
          <RotateCcw /> Recomeçar
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4" aria-live="polite">
        {!lines.length && (
          <div className="m-auto flex flex-col items-center gap-3 text-center text-sm text-muted-foreground">
            Escreva como se fosse o cliente.
            <div className="flex flex-wrap justify-center gap-2">
              {['Oi', 'O bico entupiu', 'Onde está meu pedido?'].map((s) => (
                <Button key={s} variant="outline" size="sm" onClick={() => send(s)}>
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {lines.map((l, i) => (
          <div
            key={i}
            className={cn(
              'max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm',
              l.who === 'cliente' && 'self-end bg-accent/20',
              l.who === 'robo' && 'self-start bg-secondary',
              l.who === 'sistema' && 'max-w-full self-center px-0 py-0 text-center text-xs text-muted-foreground',
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- endereço livre */}
            {l.image ? <img src={l.image} alt="Imagem enviada ao cliente" className="max-h-64 rounded" /> : <Rich text={l.text} />}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="flex items-center gap-2 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label="Mandar uma foto" title="Mandar uma foto" onClick={() => send(null)}>
          <ImageIcon />
        </Button>
        <Input aria-label="Mensagem do cliente" value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensagem do cliente" />
        <Button type="submit" size="icon" className="shrink-0" aria-label="Enviar" disabled={busy || !text.trim()}>
          <SendHorizontal />
        </Button>
      </form>
      <div className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        <Switch label="Simular fora do horário" checked={offHours} onChange={setOffHours} />
        Simular fora do horário
      </div>
      <label className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        <span className="shrink-0">Nome no WhatsApp</span>
        <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Vazio: cliente sem nome" className="h-8" />
      </label>
    </aside>
  );
}
