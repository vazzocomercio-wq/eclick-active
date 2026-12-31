import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../common/supabase/supabase.service';
import type { OrderStatus } from '../chat-flows/order-text';
import {
  SaasOrder,
  SaasProduct,
  SaasOrderStats,
  BridgeStatus,
  CommercialSignal,
  CampaignCandidate,
  OrganicSummary,
  OrganicPostsPage,
  OrganicPostDetail,
  OrganicPostsFilters,
} from './bridge.types';

/**
 * Bridge SaaS → Active. 100% leitura, com:
 *   - Cache (`hasSaasIntegration` 5min, `getOrdersByContact` 1min)
 *   - Circuit breaker silencioso: erro → marca org como "sem SaaS" 5min,
 *     evita martelar Supabase quando bridge offline.
 *   - Toda função do service entra por `hasSaasIntegration` — se falso,
 *     retorna fallback vazio (`[]` / `null` / `0`) sem lançar.
 *   - Logs `warn`, nunca `error` — bridge offline é estado esperado.
 *
 * Migration: `supabase/migrations/052_bridge_saas_active.sql`.
 * Schema do client supabase-js já é `active` (config global em
 * SupabaseService) — `.from('v_saas_orders')` e `.rpc('xxx')` resolvem
 * automaticamente em `active.v_saas_orders` / `active.xxx`.
 */

const HAS_SAAS_TTL_MS = 5 * 60 * 1000; // 5min
const ORDERS_CACHE_TTL_MS = 60 * 1000; // 1min

@Injectable()
export class BridgeService {
  private readonly log = new Logger(BridgeService.name);
  private readonly hasSaasCache = new Map<
    string,
    { value: boolean; until: number }
  >();
  private readonly ordersCache = new Map<
    string,
    { value: SaasOrder[]; until: number }
  >();
  /** Circuit breaker: se uma chamada falhar, marca a org como "sem SaaS" por 5min. */
  private readonly brokenOrgs = new Map<string, number>();

  constructor(private readonly supabase: SupabaseService) {}

  private isBroken(orgId: string): boolean {
    const until = this.brokenOrgs.get(orgId);
    if (!until) return false;
    if (Date.now() > until) {
      this.brokenOrgs.delete(orgId);
      return false;
    }
    return true;
  }

  private breakOrg(orgId: string, err: unknown) {
    this.brokenOrgs.set(orgId, Date.now() + HAS_SAAS_TTL_MS);
    this.log.warn(
      `bridge offline para org ${orgId} por ${HAS_SAAS_TTL_MS}ms: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }

  /** True se a org tem dados no SaaS. Cache 5min + circuit breaker. */
  async hasSaasIntegration(orgId: string): Promise<boolean> {
    if (this.isBroken(orgId)) return false;

    const cached = this.hasSaasCache.get(orgId);
    if (cached && cached.until > Date.now()) return cached.value;

    try {
      const { data, error } = await this.supabase.adminClient.rpc(
        'has_saas_integration',
        { p_org_id: orgId },
      );
      if (error) throw error;
      const value = !!data;
      this.hasSaasCache.set(orgId, {
        value,
        until: Date.now() + HAS_SAAS_TTL_MS,
      });
      return value;
    } catch (err) {
      this.breakOrg(orgId, err);
      return false;
    }
  }

  /** Busca pedidos por phone/email/nickname do contato. Vazio se sem SaaS ou erro. */
  async getOrdersByContact(
    orgId: string,
    opts: {
      phone?: string | null;
      email?: string | null;
      nickname?: string | null;
      limit?: number;
    },
  ): Promise<SaasOrder[]> {
    if (!(await this.hasSaasIntegration(orgId))) return [];

    const cacheKey = `${orgId}:${opts.phone ?? ''}:${opts.email ?? ''}:${
      opts.nickname ?? ''
    }`;
    const cached = this.ordersCache.get(cacheKey);
    if (cached && cached.until > Date.now()) return cached.value;

    try {
      const { data, error } = await this.supabase.adminClient.rpc(
        'get_saas_orders_by_contact',
        {
          p_org_id: orgId,
          p_phone: opts.phone ?? null,
          p_email: opts.email ?? null,
          p_buyer_nickname: opts.nickname ?? null,
          p_limit: opts.limit ?? 20,
        },
      );
      if (error) throw error;
      const value = (data ?? []) as SaasOrder[];
      this.ordersCache.set(cacheKey, {
        value,
        until: Date.now() + ORDERS_CACHE_TTL_MS,
      });
      return value;
    } catch (err) {
      this.log.warn(`getOrdersByContact falhou para ${orgId}: ${String(err)}`);
      return [];
    }
  }

  /** Busca um pedido específico por marketplace_order_id, tracking ou id. */
  async getOrderByQuery(
    orgId: string,
    query: string,
  ): Promise<SaasOrder | null> {
    if (!(await this.hasSaasIntegration(orgId))) return null;
    try {
      const { data, error } = await this.supabase.adminClient
        .from('v_saas_orders')
        .select('*')
        .eq('organization_id', orgId)
        .or(
          `marketplace_order_id.eq.${query},shipping_tracking_number.eq.${query},id.eq.${query}`,
        )
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as SaasOrder | null) ?? null;
    } catch (err) {
      this.log.warn(`getOrderByQuery falhou: ${String(err)}`);
      return null;
    }
  }

  /** Resolve a org do SaaS a partir da org do Active.
   *  `active.organizations.saas_org_id` mapeia Active→SaaS. Quando null
   *  (instância única / mesma org id), cai pro próprio orgId. Cache leve. */
  private readonly saasOrgCache = new Map<string, { value: string | null; until: number }>();
  private async resolveSaasOrgId(activeOrgId: string): Promise<string | null> {
    const cached = this.saasOrgCache.get(activeOrgId);
    if (cached && cached.until > Date.now()) return cached.value;
    try {
      const { data, error } = await this.supabase.adminClient
        .from('organizations')
        .select('saas_org_id')
        .eq('id', activeOrgId)
        .maybeSingle();
      if (error) throw error;
      const value =
        (data as { saas_org_id?: string | null } | null)?.saas_org_id ?? activeOrgId;
      this.saasOrgCache.set(activeOrgId, { value, until: Date.now() + HAS_SAAS_TTL_MS });
      return value;
    } catch (err) {
      this.log.warn(`resolveSaasOrgId falhou para ${activeOrgId}: ${String(err)}`);
      return activeOrgId;
    }
  }

  /** Lista produtos do catálogo do SaaS (pra seletor no Social AI Studio).
   *  Resolve a org Active→SaaS, filtra por thumbnail presente, busca por título. */
  async listProducts(
    activeOrgId: string,
    opts: { search?: string; limit?: number } = {},
  ): Promise<SaasProduct[]> {
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return [];
    if (!(await this.hasSaasIntegration(saasOrgId))) return [];
    try {
      let q = this.supabase.adminClient
        .from('v_saas_products')
        .select(
          'id,organization_id,ml_listing_id,title,sku,price,cost,stock_quantity,category,thumbnail_url,status,marketplace,margin_percent,metadata,created_at,updated_at,photos,description',
        )
        .eq('organization_id', saasOrgId)
        .not('thumbnail_url', 'is', null)
        .order('updated_at', { ascending: false, nullsFirst: false })
        .limit(Math.min(opts.limit ?? 60, 200));
      if (opts.search?.trim()) {
        q = q.ilike('title', `%${opts.search.trim()}%`);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as SaasProduct[];
    } catch (err) {
      this.log.warn(`listProducts falhou para ${activeOrgId}: ${String(err)}`);
      return [];
    }
  }

  /**
   * Busca produtos por termos (ilike em title/sku) na `v_atendimento_products` —
   * usado pela vendedora IA (ProductInterestService) pra achar candidatos
   * ao produto que o cliente mencionou no WhatsApp.
   *
   * Sem filtro de thumbnail (diferente do listProducts): interesse de
   * conversa não exige foto. A view é do SaaS (ilike não indexável) —
   * aceita scan com limit baixo. Fail-open: erro/sem bridge → [].
   */
  async searchProductsByTerms(
    activeOrgId: string,
    terms: string[],
    limit: number,
    storeId: string | null,
  ): Promise<SaasProduct[]> {
    // Sanitiza: ilike + .or() do PostgREST quebram com %,() e vírgula.
    const safe = terms
      .map((t) =>
        t
          .toLowerCase()
          .replace(/[%_(),.\\]/g, ' ')
          .trim(),
      )
      .filter((t) => t.length >= 2)
      .slice(0, 4);
    if (safe.length === 0) return [];

    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return [];
    if (!(await this.hasSaasIntegration(saasOrgId))) return [];
    try {
      const orClause = safe
        .flatMap((t) => [`title.ilike.%${t}%`, `sku.ilike.%${t}%`])
        .join(',');
      const { data, error } = await this.supabase.adminClient
        .from('v_atendimento_products')
        .select(
          'id,organization_id,ml_listing_id,title,sku,price,cost,stock_quantity,category,thumbnail_url,status,marketplace,margin_percent,metadata,created_at,updated_at,description',
        )
        .eq('organization_id', saasOrgId)
        .filter('store_id', storeId ? 'eq' : 'is', storeId ?? 'null')
        .or(orClause)
        .limit(Math.min(limit, 50));
      if (error) throw error;
      return (data ?? []) as SaasProduct[];
    } catch (err) {
      this.log.warn(
        `searchProductsByTerms falhou para ${activeOrgId}: ${String(err)}`,
      );
      return [];
    }
  }

  /** Produto único por id na `v_atendimento_products` (refresh de estoque/preço
   *  da vendedora IA). Fail-open: erro/sem bridge → null. */
  async getProductById(
    activeOrgId: string,
    productId: string,
    storeId: string | null = null,
  ): Promise<SaasProduct | null> {
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    if (!(await this.hasSaasIntegration(saasOrgId))) return null;
    try {
      const { data, error } = await this.supabase.adminClient
        .from('v_atendimento_products')
        .select(
          'id,organization_id,ml_listing_id,title,sku,price,cost,stock_quantity,category,thumbnail_url,status,marketplace,margin_percent,metadata,created_at,updated_at,description',
        )
        .eq('organization_id', saasOrgId)
        .eq('id', productId)
        .filter('store_id', storeId ? 'eq' : 'is', storeId ?? 'null')
        .maybeSingle();
      if (error) throw error;
      return (data as SaasProduct | null) ?? null;
    } catch (err) {
      this.log.warn(`getProductById falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  /** Lista produtos do TikTok Shop (2ª fonte do seletor do Social AI Studio).
   *  Mesma forma de SaasProduct (view active.v_saas_tiktok_products), só muda
   *  a origem — marketplace='tiktok_shop'. Filtra por thumbnail presente. */
  async listTikTokProducts(
    activeOrgId: string,
    opts: { search?: string; limit?: number } = {},
  ): Promise<SaasProduct[]> {
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return [];
    if (!(await this.hasSaasIntegration(saasOrgId))) return [];
    try {
      let q = this.supabase.adminClient
        .from('v_saas_tiktok_products')
        .select(
          'id,organization_id,ml_listing_id,title,sku,price,cost,stock_quantity,category,thumbnail_url,status,marketplace,margin_percent,metadata,created_at,updated_at,photos,description',
        )
        .eq('organization_id', saasOrgId)
        .not('thumbnail_url', 'is', null)
        .order('updated_at', { ascending: false, nullsFirst: false })
        .limit(Math.min(opts.limit ?? 60, 200));
      if (opts.search?.trim()) {
        q = q.ilike('title', `%${opts.search.trim()}%`);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as SaasProduct[];
    } catch (err) {
      this.log.warn(`listTikTokProducts falhou para ${activeOrgId}: ${String(err)}`);
      return [];
    }
  }

  // ── Ponte Canva (proxy HTTP pro SaaS) ──────────────────────────────────
  //
  // O token Canva + lógica de export (OAuth refresh, job polling) vivem no
  // SaaS (fonte única — refresh_token rotation não pode ter 2 donos). O Active
  // só proxia via `/internal/canva/*` autenticado por X-Internal-Key. O web
  // chama o Active normal (JWT) → secret nunca toca o browser.

  private saasInternalConfig(): { baseUrl: string; key: string } | null {
    const baseUrl = (process.env.SAAS_API_URL ?? '').replace(/\/+$/, '');
    const key = process.env.SAAS_INTERNAL_KEY ?? process.env.INTERNAL_API_KEY;
    if (!baseUrl || !key) {
      this.log.warn('ponte Canva: SAAS_API_URL/SAAS_INTERNAL_KEY ausentes');
      return null;
    }
    return { baseUrl, key };
  }

  /** Lista designs do Canva da org (via SaaS). Vazio se sem config/erro. */
  async listCanvaDesigns(
    activeOrgId: string,
    q?: string,
  ): Promise<Array<{ id: string; title: string; thumbnailUrl: string | null }>> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return [];
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return [];
    try {
      const url = new URL(`${cfg.baseUrl}/internal/canva/designs`);
      url.searchParams.set('org_id', saasOrgId);
      if (q?.trim()) url.searchParams.set('q', q.trim());
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        this.log.warn(`listCanvaDesigns SaaS ${res.status}`);
        return [];
      }
      const json = (await res.json()) as {
        designs?: Array<{ id: string; title: string; thumbnailUrl: string | null }>;
      };
      return json.designs ?? [];
    } catch (err) {
      this.log.warn(`listCanvaDesigns falhou para ${activeOrgId}: ${String(err)}`);
      return [];
    }
  }

  /** Situação de um pedido na separação e no transporte (só leitura).
   *  null = pedido não encontrado; lança quando a consulta falha. */
  async getOrderStatus(activeOrgId: string, reference: string, phone: string | null): Promise<OrderStatus | null> {
    const cfg = this.saasInternalConfig();
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!cfg || !saasOrgId) throw new Error('ligação com o e-Click não configurada');
    const res = await fetch(`${cfg.baseUrl}/internal/order-status`, {
      method: 'POST',
      headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saas_org_id: saasOrgId, reference, phone }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`consulta de pedido: ${res.status}`);
    return ((await res.json()) as { order: OrderStatus | null }).order;
  }

  /** Vitrine inteira de uma loja, para o atendimento por menu procurar nela. */
  async listStoreProducts(activeOrgId: string, storeId: string | null): Promise<SaasProduct[]> {
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId || !(await this.hasSaasIntegration(saasOrgId))) return [];
    const { data, error } = await this.supabase.adminClient
      .from('v_atendimento_products')
      .select('id,title,price,thumbnail_url')
      .eq('organization_id', saasOrgId)
      .filter('store_id', storeId ? 'eq' : 'is', storeId ?? 'null')
      .limit(1000);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as SaasProduct[];
  }

  /** Exporta um design do Canva como imagem https estável (via SaaS). */
  async exportCanvaDesign(
    activeOrgId: string,
    designId: string,
  ): Promise<{ url: string } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/canva/export`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_id: saasOrgId, design_id: designId }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        this.log.warn(`exportCanvaDesign SaaS ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { url?: string };
      return json.url ? { url: json.url } : null;
    } catch (err) {
      this.log.warn(`exportCanvaDesign falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  // ── Ponte de checkout Stripe (proxy HTTP pro backend SaaS) ─────────────
  //
  // O Stripe vive SÓ no backend SaaS (fonte única das chaves/webhook). A
  // vendedora IA (sale flow) cria o whatsapp_order local (fonte da verdade)
  // e pede ao SaaS pra abrir o Checkout Session. Mesma config (SAAS_API_URL +
  // SAAS_INTERNAL_KEY) das outras pontes internas.

  /** True se a ponte interna pro SaaS está configurada (SAAS_API_URL +
   *  SAAS_INTERNAL_KEY/INTERNAL_API_KEY). Usado pelo gate do sale flow pra
   *  liberar o provider Stripe sem poluir o log (não avisa quando ausente). */
  hasSaasInternalConfig(): boolean {
    const baseUrl = (process.env.SAAS_API_URL ?? '').replace(/\/+$/, '');
    const key = process.env.SAAS_INTERNAL_KEY ?? process.env.INTERNAL_API_KEY;
    return !!baseUrl && !!key;
  }

  /**
   * Cria um Checkout Session Stripe no backend SaaS pra uma venda fechada no
   * WhatsApp. Resolve a org Active→SaaS e envia itens/preços (da FONTE, nunca
   * do LLM) + metadata de correlação. Retorna { url, session_id }.
   * Fail-open: sem config/erro/timeout/resposta inválida → null (o caller faz
   * handoff educado, sem exception pro cliente).
   */
  async createWaCheckout(
    activeOrgId: string,
    payload: {
      items: Array<{ name: string; price: number; qty: number; image_url?: string }>;
      customer_email?: string;
      metadata: {
        active_wa_order_id: string;
        active_conversation_id: string;
        active_org_id: string;
      };
    },
  ): Promise<{ url: string; session_id: string } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/wa-checkout`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ saas_org_id: saasOrgId, ...payload }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        this.log.warn(`createWaCheckout SaaS ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { url?: string; session_id?: string };
      if (!json.url || !json.session_id) {
        this.log.warn('createWaCheckout: resposta sem url/session_id');
        return null;
      }
      return { url: json.url, session_id: json.session_id };
    } catch (err) {
      this.log.warn(`createWaCheckout falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  // ── Ponte de vídeo / Reel (proxy HTTP pro pipeline do SaaS) ────────────
  //
  // O motor de vídeo (Kling/Veo/Sora, jobs assíncronos) vive no SaaS. O Active
  // só dispara e faz poll via `/internal/creative/social-video`. Mesma config
  // (SAAS_API_URL + SAAS_INTERNAL_KEY) da ponte Canva.

  async startSocialVideo(
    activeOrgId: string,
    dto: {
      catalog_product_id?: string;
      product_title?: string;
      product_photo_url: string;
      category?: string;
      mode: 'product_photo' | 'ai_scene';
      prompt: string;
      scene_prompt?: string;
      aspect_ratio?: '1:1' | '16:9' | '9:16';
      duration_seconds?: number;
      model_name?: string;
      camera_motion?: string;
      max_cost_usd?: number;
    },
  ): Promise<{ job_id: string } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/creative/social-video`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_id: saasOrgId, ...dto }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        this.log.warn(`startSocialVideo SaaS ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { job_id?: string };
      return json.job_id ? { job_id: json.job_id } : null;
    } catch (err) {
      this.log.warn(`startSocialVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  async getSocialVideo(
    activeOrgId: string,
    jobId: string,
  ): Promise<{
    status: string;
    public_url: string | null;
    preview_url: string | null;
    error: string | null;
  } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const url = new URL(`${cfg.baseUrl}/internal/creative/social-video/${encodeURIComponent(jobId)}`);
      url.searchParams.set('org_id', saasOrgId);
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        this.log.warn(`getSocialVideo SaaS ${res.status}`);
        return null;
      }
      return (await res.json()) as {
        status: string;
        public_url: string | null;
        preview_url: string | null;
        error: string | null;
      };
    } catch (err) {
      this.log.warn(`getSocialVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  /** E3 — dispara reel multi-cena (N fotos → N clipes → 1 vídeo). */
  async startMultiSceneVideo(
    activeOrgId: string,
    dto: {
      photo_urls: string[];
      prompt: string;
      catalog_product_id?: string;
      product_title?: string;
      category?: string;
      aspect_ratio?: '1:1' | '16:9' | '9:16';
      duration_seconds?: number;
      model_name?: string;
      camera_motion?: string;
      max_cost_usd?: number;
    },
  ): Promise<{ job_ids: string[] } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/creative/social-video-multi`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_id: saasOrgId, mode: 'product_photo', ...dto }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) {
        this.log.warn(`startMultiSceneVideo SaaS ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { job_ids?: string[] };
      return json.job_ids?.length ? { job_ids: json.job_ids } : null;
    } catch (err) {
      this.log.warn(`startMultiSceneVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  /** E3 — status do multi-cena (concatena quando todos prontos). */
  async getMultiSceneVideo(
    activeOrgId: string,
    jobIds: string[],
  ): Promise<{
    status: string;
    public_url: string | null;
    preview_url: string | null;
    error: string | null;
  } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg || !jobIds.length) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const url = new URL(`${cfg.baseUrl}/internal/creative/social-video-multi`);
      url.searchParams.set('org_id', saasOrgId);
      url.searchParams.set('job_ids', jobIds.join(','));
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(40_000),
      });
      if (!res.ok) {
        this.log.warn(`getMultiSceneVideo SaaS ${res.status}`);
        return null;
      }
      return (await res.json()) as {
        status: string;
        public_url: string | null;
        preview_url: string | null;
        error: string | null;
      };
    } catch (err) {
      this.log.warn(`getMultiSceneVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  // ─── Sinais comerciais (Social Commerce AI Fase 2) ──────────────────────

  /** Sinais comerciais (margem/estoque/overstock/demanda) de produtos. */
  async getCommercialSignals(
    activeOrgId: string,
    productIds: string[],
  ): Promise<CommercialSignal[]> {
    const cfg = this.saasInternalConfig();
    if (!cfg || !productIds.length) return [];
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return [];
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/products/commercial-signals`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_id: saasOrgId, product_ids: productIds }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        this.log.warn(`getCommercialSignals SaaS ${res.status}`);
        return [];
      }
      const json = (await res.json()) as { signals?: CommercialSignal[] };
      return json.signals ?? [];
    } catch (err) {
      this.log.warn(`getCommercialSignals falhou para ${activeOrgId}: ${String(err)}`);
      return [];
    }
  }

  /** Produtos candidatos a campanha, rankeados por estratégia comercial. */
  async getCampaignCandidates(
    activeOrgId: string,
    strategy: string,
    limit: number,
  ): Promise<CampaignCandidate[]> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return [];
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return [];
    try {
      const url = new URL(`${cfg.baseUrl}/internal/products/campaign-candidates`);
      url.searchParams.set('org_id', saasOrgId);
      url.searchParams.set('strategy', strategy);
      url.searchParams.set('limit', String(limit));
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        this.log.warn(`getCampaignCandidates SaaS ${res.status}`);
        return [];
      }
      const json = (await res.json()) as { candidates?: CampaignCandidate[] };
      return json.candidates ?? [];
    } catch (err) {
      this.log.warn(`getCampaignCandidates falhou para ${activeOrgId}: ${String(err)}`);
      return [];
    }
  }

  /** Resumo orgânico (analytics) coletado no SaaS — pro Social Intelligence. */
  async getOrganicSummary(activeOrgId: string): Promise<OrganicSummary | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const url = new URL(`${cfg.baseUrl}/internal/analytics/organic-summary`);
      url.searchParams.set('org_id', saasOrgId);
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        this.log.warn(`getOrganicSummary SaaS ${res.status}`);
        return null;
      }
      return (await res.json()) as OrganicSummary;
    } catch (err) {
      this.log.warn(`getOrganicSummary falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  /** Lista de posts orgânicos com métricas individuais + score (drill-down TR-A). */
  async listOrganicPosts(
    activeOrgId: string,
    filters: OrganicPostsFilters = {},
  ): Promise<OrganicPostsPage> {
    const empty: OrganicPostsPage = { posts: [], total: 0 };
    const cfg = this.saasInternalConfig();
    if (!cfg) return empty;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return empty;
    try {
      const url = new URL(`${cfg.baseUrl}/internal/analytics/posts`);
      url.searchParams.set('org_id', saasOrgId);
      if (filters.format) url.searchParams.set('format', filters.format);
      if (filters.network) url.searchParams.set('network', filters.network);
      if (filters.account) url.searchParams.set('account', filters.account);
      if (filters.search) url.searchParams.set('search', filters.search);
      if (filters.sort) url.searchParams.set('sort', filters.sort);
      if (filters.limit != null) url.searchParams.set('limit', String(filters.limit));
      if (filters.offset != null) url.searchParams.set('offset', String(filters.offset));
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        this.log.warn(`listOrganicPosts SaaS ${res.status}`);
        return empty;
      }
      return (await res.json()) as OrganicPostsPage;
    } catch (err) {
      this.log.warn(`listOrganicPosts falhou para ${activeOrgId}: ${String(err)}`);
      return empty;
    }
  }

  /** Detalhe de 1 post: métricas + série diária + benchmark do formato. */
  async getOrganicPostDetail(
    activeOrgId: string,
    postId: string,
  ): Promise<OrganicPostDetail | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const url = new URL(
        `${cfg.baseUrl}/internal/analytics/posts/${encodeURIComponent(postId)}`,
      );
      url.searchParams.set('org_id', saasOrgId);
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        if (res.status !== 404) this.log.warn(`getOrganicPostDetail SaaS ${res.status}`);
        return null;
      }
      return (await res.json()) as OrganicPostDetail;
    } catch (err) {
      this.log.warn(`getOrganicPostDetail falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  // ─── Avatar D-ID (Influenciador IA — Fase 3) ────────────────────────────

  async startAvatarVideo(
    activeOrgId: string,
    dto: {
      script: string;
      presenter_image_url?: string;
      voice_id?: string;
      name?: string;
    },
  ): Promise<{ job_id: string } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/creative/avatar-video`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_id: saasOrgId, ...dto }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!res.ok) {
        this.log.warn(`startAvatarVideo SaaS ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { job_id?: string };
      return json.job_id ? { job_id: json.job_id } : null;
    } catch (err) {
      this.log.warn(`startAvatarVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  async getAvatarVideo(
    activeOrgId: string,
    jobId: string,
  ): Promise<{ status: string; public_url: string | null; error: string | null } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const url = new URL(
        `${cfg.baseUrl}/internal/creative/avatar-video/${encodeURIComponent(jobId)}`,
      );
      url.searchParams.set('org_id', saasOrgId);
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { 'X-Internal-Key': cfg.key },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        this.log.warn(`getAvatarVideo SaaS ${res.status}`);
        return null;
      }
      return (await res.json()) as {
        status: string;
        public_url: string | null;
        error: string | null;
      };
    } catch (err) {
      this.log.warn(`getAvatarVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  /** UGC com avatar: pede ao SaaS pra compor produto (fundo) + avatar (PiP). */
  async composeOverlayVideo(
    activeOrgId: string,
    dto: {
      product_url: string;
      avatar_url: string;
      corner?: 'br' | 'bl' | 'tr' | 'tl';
      size_pct?: number;
    },
  ): Promise<{ public_url: string } | null> {
    const cfg = this.saasInternalConfig();
    if (!cfg) return null;
    const saasOrgId = await this.resolveSaasOrgId(activeOrgId);
    if (!saasOrgId) return null;
    try {
      const res = await fetch(`${cfg.baseUrl}/internal/creative/social-video-compose`, {
        method: 'POST',
        headers: { 'X-Internal-Key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ org_id: saasOrgId, ...dto }),
        signal: AbortSignal.timeout(180_000),
      });
      if (!res.ok) {
        this.log.warn(`composeOverlayVideo SaaS ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { public_url?: string };
      return json.public_url ? { public_url: json.public_url } : null;
    } catch (err) {
      this.log.warn(`composeOverlayVideo falhou para ${activeOrgId}: ${String(err)}`);
      return null;
    }
  }

  /** Produto por SKU ou ml_listing_id. */
  async getProduct(
    orgId: string,
    opts: { sku?: string; mlListingId?: string },
  ): Promise<SaasProduct | null> {
    if (!(await this.hasSaasIntegration(orgId))) return null;
    try {
      const { data, error } = await this.supabase.adminClient.rpc(
        'get_saas_product',
        {
          p_org_id: orgId,
          p_sku: opts.sku ?? null,
          p_ml_listing_id: opts.mlListingId ?? null,
        },
      );
      if (error) throw error;
      const rows = (data ?? []) as SaasProduct[];
      return rows[0] ?? null;
    } catch (err) {
      this.log.warn(`getProduct falhou: ${String(err)}`);
      return null;
    }
  }

  /** Últimos pedidos da org (dashboard). */
  async getRecentOrders(orgId: string, limit = 10): Promise<SaasOrder[]> {
    if (!(await this.hasSaasIntegration(orgId))) return [];
    try {
      const { data, error } = await this.supabase.adminClient
        .from('v_saas_orders')
        .select('*')
        .eq('organization_id', orgId)
        .order('date_created', { ascending: false, nullsFirst: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as SaasOrder[];
    } catch (err) {
      this.log.warn(`getRecentOrders falhou: ${String(err)}`);
      return [];
    }
  }

  /** Estatísticas agregadas (total, atrasados, entregues, revenue). */
  async getOrderStats(orgId: string, sinceDays = 30): Promise<SaasOrderStats> {
    const empty: SaasOrderStats = {
      total_orders: 0,
      delayed_orders: 0,
      delivered_orders: 0,
      total_revenue: 0,
    };
    if (!(await this.hasSaasIntegration(orgId))) return empty;
    try {
      const since = new Date(
        Date.now() - sinceDays * 24 * 60 * 60 * 1000,
      ).toISOString();
      const { data, error } = await this.supabase.adminClient.rpc(
        'get_saas_order_stats',
        { p_org_id: orgId, p_since: since },
      );
      if (error) throw error;
      const rows = (data ?? []) as SaasOrderStats[];
      return rows[0] ?? empty;
    } catch (err) {
      this.log.warn(`getOrderStats falhou: ${String(err)}`);
      return empty;
    }
  }

  /** Status pra UI: has_saas + cache_ttl. */
  async getStatus(orgId: string): Promise<BridgeStatus> {
    return {
      has_saas: await this.hasSaasIntegration(orgId),
      checked_at: new Date().toISOString(),
      cache_ttl_ms: HAS_SAAS_TTL_MS,
    };
  }

  /** Invalida caches da org (chamar de webhooks do SaaS quando rolar mudança). */
  invalidate(orgId: string) {
    this.hasSaasCache.delete(orgId);
    this.brokenOrgs.delete(orgId);
    for (const key of this.ordersCache.keys()) {
      if (key.startsWith(`${orgId}:`)) this.ordersCache.delete(key);
    }
  }
}
