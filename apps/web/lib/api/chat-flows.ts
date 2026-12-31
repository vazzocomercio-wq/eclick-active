import { api } from './client';

// Espelha apps/api/src/modules/chat-flows/flow-engine.ts

export type FlowAction =
  | { type: 'create_deal'; pipeline_id: string; stage_id: string }
  | { type: 'add_tag'; tag: string }
  | { type: 'notify_team'; message: string }
  | { type: 'handoff' };

export interface FlowOption {
  label: string;
  keywords: string[];
  next: string | null;
}

export interface FlowStep {
  id: string;
  name: string;
  kind: 'menu' | 'question' | 'message';
  text: string;
  options?: FlowOption[];
  save_as?: string;
  validation?: 'any' | 'number' | 'email';
  invalid_text?: string;
  lookup?: 'order' | null;
  next?: string | null;
  actions?: FlowAction[];
}

export interface FlowTrigger {
  id: string;
  name: string;
  phrases: string[];
  match: 'contains' | 'exact';
  reply: string;
  interrupt: boolean;
  then: 'resume' | 'goto' | 'wait';
  next?: string | null;
  actions?: FlowAction[];
}

export interface FlowConfig {
  greeting: string;
  start_step: string;
  steps: FlowStep[];
  triggers: FlowTrigger[];
  fallback: { text: string; max_misses: number };
  media_text: string;
  handoff: { keywords: string[]; text: string; off_hours_text: string; pause_hours: number };
  reset_hours: number;
  delay_seconds: number;
  knowledge: { enabled: boolean; check_text: string };
  products: { enabled: boolean; show_price: boolean; store_url: string };
  ai: { enabled: boolean; instructions: string; forbidden_words: string[] };
}

export interface ChatFlowSummary {
  id: string;
  name: string;
  channel_id: string | null;
  is_active: boolean;
  published_at: string | null;
  updated_at: string;
}

export interface ChatFlow extends ChatFlowSummary {
  draft: FlowConfig;
  published: FlowConfig | null;
  problems: string[];
}

export interface FlowOptions {
  channels: Array<{ id: string; name: string; channel_type: string; status: string }>;
  pipelines: Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>;
}

export interface SimulationResult {
  state: Record<string, unknown>;
  reply: string | null;
  images?: string[];
  actions: FlowAction[];
  events: Array<{ kind: string; ref?: string }>;
}

export interface FlowInsights {
  started: number;
  handoffs: number;
  not_understood: number;
  answered: number;
  helped: number;
  not_helped: number;
  orders: number;
  options: Array<{ ref: string; total: number }>;
  triggers: Array<{ ref: string; total: number }>;
  unmatched: Array<{ id: string; text: string; conversation_id: string | null; created_at: string }>;
}

export interface AnswerInput {
  slug?: string;
  topic?: string;
  title?: string;
  questions?: string[];
  reply?: string;
  image_urls?: string[];
  link?: string | null;
  origin?: 'manual' | 'equipe';
  status?: 'draft' | 'published' | 'ignored';
}

export interface ChatAnswer {
  id: string;
  topic: string;
  title: string;
  questions: string[];
  reply: string;
  image_urls: string[];
  link: string | null;
  sources: string[];
  status: 'draft' | 'published';
  used: number;
  helped: number;
  not_helped: number;
}

export interface Learned {
  slug: string;
  question: string;
  reply: string;
  conversation_id: string;
}

export const chatFlowsApi = {
  answers: (id: string) => api.get<ChatAnswer[]>(`/chat-flows/${id}/answers`),
  learned: (id: string) => api.get<Learned[]>(`/chat-flows/${id}/learned`),
  createAnswer: (id: string, input: AnswerInput) => api.post<ChatAnswer>(`/chat-flows/${id}/answers`, input),
  updateAnswer: (answerId: string, input: AnswerInput) => api.patch<ChatAnswer>(`/chat-flows/answers/${answerId}`, input),
  removeAnswer: (answerId: string) => api.delete<void>(`/chat-flows/answers/${answerId}`),
  list: () => api.get<ChatFlowSummary[]>('/chat-flows'),
  options: () => api.get<FlowOptions>('/chat-flows/options'),
  get: (id: string) => api.get<ChatFlow>(`/chat-flows/${id}`),
  create: (input: { name?: string; copy_from?: string }) => api.post<ChatFlow>('/chat-flows', input),
  update: (id: string, input: { name?: string; channel_id?: string | null; draft?: FlowConfig }) =>
    api.patch<ChatFlow>(`/chat-flows/${id}`, input),
  publish: (id: string) => api.post<ChatFlow>(`/chat-flows/${id}/publish`),
  setActive: (id: string, active: boolean) => api.post<ChatFlow>(`/chat-flows/${id}/active`, { active }),
  remove: (id: string) => api.delete<void>(`/chat-flows/${id}`),
  simulate: (input: { flow_id: string; draft: FlowConfig; state: unknown; text: string | null; off_hours: boolean; name?: string }) =>
    api.post<SimulationResult>('/chat-flows/simulate', input),
  insights: (id: string) => api.get<FlowInsights>(`/chat-flows/${id}/insights`),
  resolveUnmatched: (eventId: string) => api.post<void>(`/chat-flows/events/${eventId}/resolve`),
};
