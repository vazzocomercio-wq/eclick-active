import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../../../common/supabase/supabase.service';
import { EventsGateway } from '../../../gateways/events.gateway';
import { SocialContentsService } from '../social-contents.service';
import { ImageGenerationService } from '../image-generation/image-generation.service';
import { SocialChannelCredentialsService } from './social-channel-credentials.service';
import { InstagramGraphProvider } from './providers/instagram-graph.provider';
import { TikTokBusinessProvider } from './providers/tiktok.provider';
import type {
  PublishingProvider,
  PublishInput,
  PublishResult,
  PublishingChannel,
  PublishTarget,
  SocialPublishAttempt,
} from './publishing.types';
import type { SocialContent } from '../social.types';

export interface ChannelOutcome {
  channel: PublishingChannel;
  result: PublishResult;
}

export interface PublishContentResult {
  content_id: string;
  outcomes: ChannelOutcome[];
  any_success: boolean;
}

const CHANNEL_MAP: Record<string, PublishingChannel> = {
  instagram: 'instagram_business',
  instagram_business: 'instagram_business',
  tiktok: 'tiktok_business',
  tiktok_business: 'tiktok_business',
  facebook: 'facebook_page',
};

/**
 * Orquestrador de publicação. Despacha pra cada provider conforme os
 * canais agendados no conteúdo, registra cada tentativa e atualiza
 * status final.
 */
@Injectable()
export class SocialPublishingService {
  private readonly log = new Logger(SocialPublishingService.name);
  private readonly providers: Map<PublishingChannel, PublishingProvider>;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly events: EventsGateway,
    private readonly contents: SocialContentsService,
    private readonly images: ImageGenerationService,
    private readonly creds: SocialChannelCredentialsService,
    instagram: InstagramGraphProvider,
    tiktok: TikTokBusinessProvider,
  ) {
    this.providers = new Map<PublishingChannel, PublishingProvider>([
      ['instagram_business', instagram],
      ['tiktok_business', tiktok],
    ]);
  }

  async publishContent(
    orgId: string,
    contentId: string,
    targets?: PublishTarget[],
    tiktokMode?: 'direct' | 'draft',
  ): Promise<PublishContentResult> {
    const content = await this.contents.findById(orgId, contentId);
    // Bloqueia re-publicação acidental — MAS permite quando o usuário escolhe
    // alvos explícitos (publicar em conta(s) adicional(is) de propósito).
    if (content.status === 'published' && !(targets && targets.length)) {
      throw new BadRequestException('Conteúdo já publicado');
    }

    // Reivindica o conteúdo via compare-and-swap no publish_attempts_count.
    // Um publish de vídeo leva minutos e o worker roda a cada 60s — sem isso,
    // tick sobreposto (ou clique manual simultâneo) publicaria em dobro na
    // conta do cliente. Só um processo vence o CAS; o outro recebe 400.
    const { data: claimed, error: claimErr } = await this.supabase.adminClient
      .from('social_contents')
      .update({
        publish_attempts_count: content.publish_attempts_count + 1,
      } as never)
      .eq('id', contentId)
      .eq('org_id', orgId)
      .eq('publish_attempts_count', content.publish_attempts_count)
      .select('id');
    if (claimErr) throw claimErr;
    if (!claimed?.length) {
      throw new BadRequestException(
        'Este conteúdo já está sendo publicado por outro processo. Aguarde alguns instantes.',
      );
    }

    // Jobs = (canal, conta específica?). Com targets, publica SÓ nas contas
    // escolhidas; sem targets, cai no comportamento antigo (1 conta/canal).
    let jobs: Array<{ channel: PublishingChannel; credId?: string }>;
    if (targets && targets.length) {
      jobs = targets
        .map((t) => ({ channel: CHANNEL_MAP[t.channel] ?? t.channel, credId: t.credential_id }))
        .filter((j) => !!j.credId);
    } else {
      jobs = (content.scheduled_channels ?? content.channels)
        .map((c) => CHANNEL_MAP[c])
        .filter((c): c is PublishingChannel => !!c)
        .map((channel) => ({ channel, credId: undefined as string | undefined }));
    }

    if (jobs.length === 0) {
      throw new BadRequestException('Nenhum canal/conta válido pra publicar');
    }

    // Instagram/TikTok baixam a mídia pela URL — se a signed URL venceu
    // (ou vence durante o publish), a plataforma falha ao buscar o arquivo.
    await this.refreshExpiringMediaUrls(content);

    const input = this.buildPublishInput(content, tiktokMode);
    const outcomes: ChannelOutcome[] = [];
    const externalIds: Record<string, string> = {
      ...((content.external_post_ids as Record<string, string> | null) ?? {}),
    };

    for (const job of jobs) {
      const channel = job.channel;
      const provider = this.providers.get(channel);
      if (!provider) {
        outcomes.push({
          channel,
          result: {
            success: false,
            error_code: 'no_provider',
            error_message: `Provider não registrado pra canal ${channel}`,
            provider_response: {},
          },
        });
        continue;
      }

      const t0 = Date.now();
      const result = await provider.publish(orgId, input, content.brand_id, job.credId);
      const elapsed = Date.now() - t0;

      // Registra attempt (conta específica quando escolhida)
      const credId =
        job.credId ?? (await this.creds.findActive(orgId, channel, content.brand_id))?.id ?? null;
      await this.supabase.adminClient.from('social_publish_attempts').insert({
        org_id: orgId,
        content_id: contentId,
        channel,
        credential_id: credId,
        status: result.success ? 'success' : 'failed',
        external_post_id: result.external_post_id ?? null,
        external_post_url: result.external_post_url ?? null,
        provider_response: result.provider_response,
        error_message: result.error_message ?? null,
        error_code: result.error_code ?? null,
        attempted_at: new Date(t0).toISOString(),
        completed_at: new Date().toISOString(),
        duration_ms: elapsed,
      });

      if (result.success && result.external_post_id) {
        externalIds[channel] = result.external_post_id;
      }
      outcomes.push({ channel, result });
    }

    const anySuccess = outcomes.some((o) => o.result.success);
    const allSuccess = outcomes.every((o) => o.result.success);
    const lastError = outcomes
      .filter((o) => !o.result.success)
      .map((o) => `${o.channel}: ${o.result.error_message}`)
      .join(' | ');

    // Atualiza content (publish_attempts_count já foi incrementado no claim)
    //
    // published_at NUNCA volta pra null: publicar numa conta ADICIONAL é um
    // caso previsto (`targets`), e se essa segunda tentativa falha o `null`
    // apagava a data da publicação que DEU CERTO antes — o post continua no
    // ar no Instagram e o sistema passa a jurar que nunca publicou. Só
    // grava quando há sucesso novo; nos outros casos, deixa como está.
    // Mesma lógica pro status: conteúdo que JÁ estava publicado não vira
    // 'failed' porque a tentativa numa conta extra deu errado. O post está
    // no ar — o que falhou foi a cópia, e isso vive em last_publish_error.
    const jaPublicado = content.status === 'published';
    const patch: Record<string, unknown> = {
      status: anySuccess || jaPublicado ? 'published' : 'failed',
      external_post_ids: externalIds,
      last_publish_error: allSuccess ? null : lastError.slice(0, 500),
    };
    if (anySuccess) patch.published_at = new Date().toISOString();

    await this.supabase.adminClient
      .from('social_contents')
      .update(patch as never)
      .eq('id', contentId)
      .eq('org_id', orgId);

    // Emite evento
    try {
      this.events.emitToOrg(
        orgId,
        anySuccess ? 'social:content-ready' : 'social:ready-to-publish',
        {
          content_id: contentId,
          content_type: content.content_type,
          title: content.title,
        },
      );
      // Evento dedicado pro editor aberto dar refresh em tempo real
      // (cobre tanto "Publicar agora" quanto o publisher agendado).
      const firstSuccess = outcomes.find((o) => o.result.success);
      this.events.emitToOrg(orgId, 'social:published', {
        content_id: contentId,
        status: anySuccess ? 'published' : 'failed',
        any_success: anySuccess,
        channels: outcomes.map((o) => o.channel),
        external_post_url: firstSuccess?.result.external_post_url ?? null,
      });
    } catch {
      /* best-effort */
    }

    return { content_id: contentId, outcomes, any_success: anySuccess };
  }

  async listAttempts(
    orgId: string,
    contentId: string,
  ): Promise<SocialPublishAttempt[]> {
    const { data, error } = await this.supabase.adminClient
      .from('social_publish_attempts')
      .select('*')
      .eq('org_id', orgId)
      .eq('content_id', contentId)
      .order('attempted_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as SocialPublishAttempt[];
  }

  // ─── helpers ────────────────────────────────────

  /**
   * Renova in-memory as signed URLs do bucket social-media que vencem nas
   * próximas 24h (o publish de vídeo pode levar minutos). A persistência
   * fica a cargo do MediaRefreshWorkerService diário.
   */
  private async refreshExpiringMediaUrls(content: SocialContent): Promise<void> {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const renewed = new Map<string, string>();
    const renew = async (
      url: string | null | undefined,
      persistedPath?: string | null,
    ): Promise<string | null> => {
      if (!url) return null;
      if (renewed.has(url)) return renewed.get(url) ?? null;
      try {
        const fresh = await this.images.refreshUrlIfExpiring(
          url,
          DAY_MS,
          persistedPath,
        );
        if (fresh) renewed.set(url, fresh);
        return fresh;
      } catch (err) {
        this.log.warn(`refresh de URL pré-publish falhou: ${String(err)}`);
        return null;
      }
    };

    for (const m of content.media ?? []) {
      m.url = (await renew(m.url, m.storage_path)) ?? m.url;
    }
    for (const s of content.slides ?? []) {
      if (s.image_url) s.image_url = (await renew(s.image_url)) ?? s.image_url;
    }
    if (content.cover_image_url) {
      content.cover_image_url =
        (await renew(content.cover_image_url)) ?? content.cover_image_url;
    }
  }

  private buildPublishInput(
    content: SocialContent,
    tiktokMode?: 'direct' | 'draft',
  ): PublishInput {
    const captionParts: string[] = [];
    if (content.caption) captionParts.push(content.caption);
    if (content.hashtags.length > 0) {
      captionParts.push(
        '',
        content.hashtags.map((h) => `#${h.replace(/^#/, '')}`).join(' '),
      );
    }
    if (content.cta) captionParts.push('', `→ ${content.cta}`);
    const caption = captionParts.join('\n');

    // Reel/TikTok: publica VÍDEO (mp4) — não imagem. O mp4 está em media[];
    // a cover_image_url é só o poster.
    const isReel =
      content.content_type === 'reel' || content.content_type === 'tiktok';
    if (isReel) {
      const videoUrl =
        content.media.find((m) => /\.mp4(\?|$)/i.test(m.url))?.url ??
        content.media[0]?.url;
      return {
        caption,
        image_urls: [],
        is_carousel: false,
        video_url: videoUrl,
        // Só JPEG: o Instagram recusa outro formato de capa e derrubaria o Reel.
        cover_url:
          content.cover_image_url &&
          /\.jpe?g(\?|$)/i.test(content.cover_image_url)
            ? content.cover_image_url
            : undefined,
        alt_text: content.media[0]?.alt_text,
        tiktok_mode: tiktokMode,
      };
    }

    const isCarousel = content.content_type === 'carousel';
    let imageUrls: string[] = [];

    if (isCarousel && content.slides.length > 0) {
      imageUrls = content.slides
        .filter((s) => !!s.image_url)
        .map((s) => s.image_url as string);
    } else if (content.cover_image_url) {
      imageUrls = [content.cover_image_url];
    } else {
      imageUrls = content.media.map((m) => m.url).filter(Boolean);
    }

    return {
      caption,
      image_urls: imageUrls,
      is_carousel: isCarousel && imageUrls.length > 1,
      alt_text: content.media[0]?.alt_text,
    };
  }
}
