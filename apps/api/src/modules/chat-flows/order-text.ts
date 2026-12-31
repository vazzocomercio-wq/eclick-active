/** Situação devolvida pelo e-Click (POST /internal/order-status). */
export interface OrderStatus {
  reference: string;
  stage: string;
  estimatedDelivery: string | null;
  dispatchBy: string | null;
  deliveredAt: string | null;
  trackingCode: string | null;
  trackingUrl: string | null;
}

const STAGE: Record<string, string> = {
  awaiting_payment: 'está aguardando a confirmação do pagamento.',
  received: 'foi confirmado e está na fila de separação.',
  picking: 'está sendo separado agora.',
  packing: 'já foi separado e está sendo embalado.',
  ready: 'está embalado, esperando a transportadora coletar ou registrar a saída.',
  shipped: 'já saiu e está a caminho.',
  delivered: 'consta como entregue.',
  delivery_failed: 'teve um problema na entrega.',
  checking: 'está em conferência com a nossa equipe.',
  cancelled: 'consta como cancelado.',
};
const NEEDS_TEAM = new Set(['delivery_failed', 'checking']);
const INSIDE = new Set(['received', 'picking', 'packing', 'ready']);

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

export function orderText(o: OrderStatus, now: Date): string {
  const lines = [`Pedido *${o.reference}*: ${STAGE[o.stage] ?? 'está em andamento.'}`];
  const future = (iso: string | null): iso is string => !!iso && new Date(iso) >= now;
  if (INSIDE.has(o.stage) && future(o.dispatchBy)) lines.push(`Deve ser despachado até ${day(o.dispatchBy)}.`);
  if (INSIDE.has(o.stage) || o.stage === 'shipped') {
    if (future(o.estimatedDelivery)) lines.push(`Previsão de entrega: até ${day(o.estimatedDelivery)}.`);
    else if (o.estimatedDelivery) lines.push(`A previsão era ${day(o.estimatedDelivery)} e já passou. Escreva *atendente* que a equipe verifica para você.`);
    else if (o.stage === 'shipped') lines.push('A transportadora ainda não informou a data de entrega.');
  }
  if (o.stage === 'delivered' && o.deliveredAt) lines.push(`Entregue em ${day(o.deliveredAt)}.`);
  if (o.trackingCode) lines.push(`Rastreio: ${o.trackingUrl ?? o.trackingCode}`);
  if (NEEDS_TEAM.has(o.stage)) lines.push('Escreva *atendente* que a equipe explica o que houve.');
  return lines.join('\n');
}
