import { Global, Module } from '@nestjs/common';
import { ZapiWebhookController } from './zapi/zapi-webhook.controller';
import { ZapiWebhookService } from './zapi/zapi-webhook.service';
import { InstagramWebhookController } from './instagram/instagram-webhook.controller';
import { InstagramWebhookService } from './instagram/instagram-webhook.service';
import { InstagramOAuthController } from './instagram/instagram-oauth.controller';
import { EmailWebhookService } from './email/email-webhook.service';
import { EmailPollerService } from './email/email-poller.service';
import { EmailConnectController } from './email/email-connect.controller';
import { TikTokWebhookController } from './tiktok/tiktok-webhook.controller';
import { TikTokWebhookService } from './tiktok/tiktok-webhook.service';
import { TikTokOAuthController } from './tiktok/tiktok-oauth.controller';
import { TikTokTokenRefreshWorker } from './tiktok/tiktok-token-refresh.worker';
import { AutoLeadService } from './auto-lead.service';
import { OutboundWebhookController } from './outbound/outbound-webhook.controller';
import { OutboundWebhookService } from './outbound/outbound-webhook.service';
import { ContactsModule } from '../contacts/contacts.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { AiModule } from '../ai/ai.module';
import { AiPersonaModule } from '../ai-persona/ai-persona.module';
import { AutomationsModule } from '../automations/automations.module';

/**
 * Marcado @Global pra que `OutboundWebhookService` seja injetável em
 * qualquer module sem precisar importar `WebhooksModule` em cada um
 * (deals, contacts, tasks, etc. dependem dele pra fire-and-forget).
 */
@Global()
@Module({
  imports: [ContactsModule, ConversationsModule, AiModule, AiPersonaModule, AutomationsModule],
  controllers: [
    ZapiWebhookController,
    OutboundWebhookController,
    InstagramWebhookController,
    InstagramOAuthController,
    EmailConnectController,
    TikTokWebhookController,
    TikTokOAuthController,
  ],
  providers: [
    ZapiWebhookService,
    AutoLeadService,
    OutboundWebhookService,
    InstagramWebhookService,
    EmailWebhookService,
    EmailPollerService,
    TikTokWebhookService,
    TikTokTokenRefreshWorker,
  ],
  exports: [AutoLeadService, OutboundWebhookService],
})
export class WebhooksModule {}
