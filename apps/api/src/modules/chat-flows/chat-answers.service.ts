import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { normalize, type FoundAnswer } from './flow-engine';

export interface ChatAnswer extends FoundAnswer {
  flow_id: string;
  slug: string;
  topic: string;
  questions: string[];
  sources: string[];
  origin: 'manual' | 'pesquisa' | 'mercado' | 'equipe';
  status: 'draft' | 'published' | 'ignored';
  updated_at: string;
}

export interface AnswerInput {
  slug?: string;
  topic?: string;
  title?: string;
  questions?: string[];
  reply?: string;
  image_urls?: string[];
  link?: string | null;
  origin?: string;
  status?: string;
}

/** Pergunta que a equipe respondeu e que pode virar resposta da base. */
export interface Learned {
  slug: string;
  question: string;
  reply: string;
  conversation_id: string;
  created_at: string;
}

interface Msg {
  id: string;
  conversation_id: string;
  direction: string;
  sender_type: string;
  plain_text: string | null;
  created_at: string;
}

const DAY = 24 * 3_600_000;
const CACHE_MS = 60_000;

/** Tira o que identifica o cliente antes de uma conversa virar resposta. */
export function hidePersonal(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail]')
    .replace(/https?:\/\/\S+/g, (u) => u.split('?')[0]!)
    .replace(/\d(?:[\s.()/-]?\d){7,}/g, '[número]');
}

/** Junta cada pergunta do cliente com o que a equipe respondeu até 24 h depois. */
export function pairReplies(messages: Msg[]): Learned[] {
  const out: Learned[] = [];
  const byConv = new Map<string, Msg[]>();
  for (const m of messages) if (m.plain_text?.trim()) byConv.set(m.conversation_id, [...(byConv.get(m.conversation_id) ?? []), m]);
  for (const list of byConv.values()) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    let asked: Msg[] = [];
    let answer: Msg[] = [];
    const close = () => {
      const question = asked.map((m) => m.plain_text!.trim()).join(' ');
      const reply = answer.map((m) => m.plain_text!.trim()).join('\n');
      // Conversa curta ("ok", "bom dia") não ensina nada.
      if (answer.length && normalize(question).split(' ').length >= 3 && reply.length >= 40)
        out.push({
          slug: `equipe-${answer[0]!.id}`,
          question: hidePersonal(question).slice(0, 300),
          reply: hidePersonal(reply).slice(0, 1500),
          conversation_id: answer[0]!.conversation_id,
          created_at: answer[0]!.created_at,
        });
      asked = [];
      answer = [];
    };
    for (const m of list) {
      if (m.direction === 'inbound') {
        if (answer.length) close();
        asked = [...asked, m].slice(-3);
      } else if (m.sender_type === 'agent') {
        const last = asked.at(-1);
        if (last && Date.parse(m.created_at) - Date.parse(last.created_at) <= DAY) answer.push(m);
      }
    }
    close();
  }
  return out.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

@Injectable()
export class ChatAnswersService {
  private readonly cache = new Map<string, { until: number; rows: ChatAnswer[] }>();

  constructor(private readonly supabase: SupabaseService) {}

  private get db() {
    return this.supabase.adminClient;
  }

  /** Base que atende o cliente. Mudança no painel vale em até 1 minuto. */
  async published(orgId: string, flowId: string): Promise<ChatAnswer[]> {
    const hit = this.cache.get(flowId);
    if (hit && hit.until > Date.now()) return hit.rows;
    const rows = (await this.rows(orgId, flowId)).filter((a) => a.status === 'published');
    this.cache.set(flowId, { until: Date.now() + CACHE_MS, rows });
    return rows;
  }

  async list(orgId: string, flowId: string) {
    const rows = (await this.rows(orgId, flowId)).filter((a) => a.status !== 'ignored');
    const { data, error } = await this.db
      .from('chat_flow_events')
      .select('kind, ref')
      .eq('org_id', orgId)
      .eq('flow_id', flowId)
      .in('kind', ['answered', 'helped', 'not_helped'])
      .order('created_at', { ascending: false })
      .limit(5000);
    if (error) throw new InternalServerErrorException(error.message);
    const total = (kind: string, id: string) => (data ?? []).filter((e) => e.kind === kind && e.ref === id).length;
    return rows.map((a) => ({
      ...a,
      used: total('answered', a.id),
      helped: total('helped', a.id),
      not_helped: total('not_helped', a.id),
    }));
  }

  async create(orgId: string, flowId: string, body: AnswerInput): Promise<ChatAnswer> {
    const { data: flow } = await this.db.from('chat_flows').select('id').eq('org_id', orgId).eq('id', flowId).maybeSingle();
    if (!flow) throw new NotFoundException('Roteiro não encontrado');
    const row = this.clean({ status: 'draft', origin: 'manual', title: 'Nova resposta', ...body });
    this.assertReady(row);
    const { data, error } = await this.db
      .from('chat_answers')
      .insert({ ...row, slug: body.slug?.slice(0, 80) || randomUUID(), org_id: orgId, flow_id: flowId })
      .select('*')
      .single();
    if (error?.code === '23505') throw new BadRequestException('Esta conversa já foi aproveitada.');
    if (error) throw new InternalServerErrorException(error.message);
    this.cache.delete(flowId);
    return data as ChatAnswer;
  }

  async update(orgId: string, id: string, body: AnswerInput): Promise<ChatAnswer> {
    const { data: before } = await this.db.from('chat_answers').select('*').eq('org_id', orgId).eq('id', id).maybeSingle();
    if (!before) throw new NotFoundException('Resposta não encontrada');
    const row = this.clean({ ...(before as ChatAnswer), ...body });
    this.assertReady(row);
    const { data, error } = await this.db.from('chat_answers').update(row).eq('org_id', orgId).eq('id', id).select('*').single();
    if (error) throw new InternalServerErrorException(error.message);
    this.cache.delete((before as ChatAnswer).flow_id);
    return data as ChatAnswer;
  }

  async remove(orgId: string, id: string): Promise<void> {
    const { error } = await this.db.from('chat_answers').delete().eq('org_id', orgId).eq('id', id);
    if (error) throw new InternalServerErrorException(error.message);
    this.cache.clear();
  }

  /** O que a equipe respondeu nos últimos 60 dias e ainda não foi aproveitado. */
  async learned(orgId: string, flowId: string): Promise<Learned[]> {
    const { data: flow } = await this.db.from('chat_flows').select('channel_id').eq('org_id', orgId).eq('id', flowId).maybeSingle();
    if (!flow?.channel_id) return [];
    const since = new Date(Date.now() - 60 * DAY).toISOString();
    const { data: convs, error } = await this.db
      .from('conversations')
      .select('id')
      .eq('org_id', orgId)
      .eq('channel_id', flow.channel_id)
      .gte('last_message_at', since)
      .order('last_message_at', { ascending: false })
      .limit(150);
    if (error) throw new InternalServerErrorException(error.message);
    const ids = (convs ?? []).map((c) => c.id as string);
    if (!ids.length) return [];
    const [messages, used] = await Promise.all([
      this.db
        .from('messages')
        .select('id, conversation_id, direction, sender_type, plain_text, created_at')
        .eq('org_id', orgId)
        .in('conversation_id', ids)
        .eq('is_internal_note', false)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1000),
      this.rows(orgId, flowId),
    ]);
    if (messages.error) throw new InternalServerErrorException(messages.error.message);
    const seen = new Set(used.map((a) => a.slug));
    return pairReplies((messages.data ?? []) as Msg[])
      .filter((p) => !seen.has(p.slug))
      .slice(0, 50);
  }

  private async rows(orgId: string, flowId: string): Promise<ChatAnswer[]> {
    const { data, error } = await this.db
      .from('chat_answers')
      .select('*')
      .eq('org_id', orgId)
      .eq('flow_id', flowId)
      .order('title')
      .limit(1000);
    if (error) throw new InternalServerErrorException(error.message);
    return (data ?? []) as ChatAnswer[];
  }

  private clean(b: AnswerInput) {
    const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const list = (v: unknown, n: number, max: number) =>
      Array.isArray(v) ? [...new Set(v.map((x) => text(x, max)).filter(Boolean))].slice(0, n) : [];
    const link = text(b.link, 500);
    if (link && !/^https:\/\/\S+$/.test(link)) throw new BadRequestException('O link precisa começar com https://');
    const images = list(b.image_urls, 3, 500);
    if (images.some((u) => !/^https:\/\/\S+$/.test(u))) throw new BadRequestException('O endereço da imagem precisa começar com https://');
    return {
      topic: text(b.topic, 60),
      title: text(b.title, 120),
      questions: list(b.questions, 40, 300),
      reply: text(b.reply, 1500),
      image_urls: images,
      link: link || null,
      origin: ['manual', 'pesquisa', 'mercado', 'equipe'].includes(b.origin ?? '') ? b.origin : 'manual',
      status: ['draft', 'published', 'ignored'].includes(b.status ?? '') ? b.status : 'draft',
    };
  }

  private assertReady(r: { status?: string; title: string; reply: string }) {
    if (r.status === 'published' && (!r.title || !r.reply)) throw new BadRequestException('Escreva o assunto e a resposta antes de publicar.');
  }
}
