import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { SupabaseModule } from './common/supabase/supabase.module';
import { LockModule } from './common/lock/lock.module';
import { AuthModule } from './common/auth/auth.module';
import { ChannelsModule as ChannelDispatcherModule } from './common/channels/channels.module';
import { PlaceholderModule } from './common/placeholder/placeholder.module';
import { LlmModule } from './common/llm/llm.module';
import { MessagingRealtimeModule } from './common/messaging-realtime/messaging-realtime.module';
import { SlackModule } from './common/slack/slack.module';
import { AgencyModule } from './modules/agency/agency.module';
import { WhatsAppCommerceModule } from './modules/whatsapp-commerce/whatsapp-commerce.module';
import { EventsModule } from './gateways/events.module';
import { AdsModule } from './modules/ads/ads.module';
import { AdsAgentModule } from './modules/ads-agent/ads-agent.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { BridgeModule } from './modules/bridge/bridge.module';
import { AiModule } from './modules/ai/ai.module';
import { AiPersonaModule } from './modules/ai-persona/ai-persona.module';
import { ChatFlowsModule } from './modules/chat-flows/chat-flows.module';
import { AiSkillsModule } from './modules/ai-skills/ai-skills.module';
import { AiTestModule } from './modules/ai-test/ai-test.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AttachmentsModule } from './modules/attachments/attachments.module';
import { AutomationsModule } from './modules/automations/automations.module';
import { AutomationBridgeModule } from './modules/automation-bridge/automation-bridge.module';
import { CalendarIntegrationsModule } from './modules/calendar-integrations/calendar-integrations.module';
import { FormsModule } from './modules/forms/forms.module';
import { BusinessHoursModule } from './modules/business-hours/business-hours.module';
import { ChannelsModule } from './modules/channels/channels.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { ContentCalendarModule } from './modules/content-calendar/content-calendar.module';
import { ConversationsModule } from './modules/conversations/conversations.module';
import { CopilotModule } from './modules/copilot/copilot.module';
import { CustomFieldsModule } from './modules/custom-fields/custom-fields.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { DealsModule } from './modules/deals/deals.module';
import { InternalModule } from './modules/internal/internal.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { MessagesModule } from './modules/messages/messages.module';
import { PagesModule } from './modules/pages/pages.module';
import { PipelinesModule } from './modules/pipelines/pipelines.module';
import { ReEngagementModule } from './modules/re-engagement/re-engagement.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SacModule } from './modules/sac/sac.module';
import { SocialModule } from './modules/social/social.module';
import { StudioCortesModule } from './modules/studio-cortes/studio-cortes.module';
import { BlogAiModule } from './modules/blog-ai/blog-ai.module';
import { ProspectModule } from './modules/prospect/prospect.module';
import { SettingsModule } from './modules/settings/settings.module';
import { TagsModule } from './modules/tags/tags.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { TeamModule } from './modules/team/team.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

@Module({
  imports: [
    // @Global infra
    SupabaseModule,
    LockModule,
    AuthModule,
    ChannelDispatcherModule,
    PlaceholderModule,
    LlmModule,
    EventsModule,
    MessagingRealtimeModule,
    SlackModule,
    // Feature modules
    ContactsModule,
    ConversationsModule,
    MessagesModule,
    PipelinesModule,
    DealsModule,
    CustomFieldsModule,
    DashboardModule,
    TasksModule,
    TagsModule,
    KnowledgeModule,
    AiPersonaModule,
    ChatFlowsModule,
    AiSkillsModule,
    BusinessHoursModule,
    AiModule,
    AiTestModule,
    AppointmentsModule,
    AttachmentsModule,
    CalendarIntegrationsModule,
    FormsModule,
    CopilotModule,
    ChannelsModule,
    SettingsModule,
    TeamModule,
    ReportsModule,
    AutomationsModule,
    ReEngagementModule,
    PagesModule,
    WebhooksModule,
    InternalModule,
    AdsModule,
    AdsAgentModule,
    AlertsModule,
    BridgeModule,
    SacModule,
    SocialModule,
    StudioCortesModule,
    BlogAiModule,
    ProspectModule,
    AgencyModule,
    WhatsAppCommerceModule,
    ContentCalendarModule,
    AutomationBridgeModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
