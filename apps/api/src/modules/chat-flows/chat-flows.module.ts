import { Global, Module } from '@nestjs/common';
import { BridgeModule } from '../bridge/bridge.module';
import { ChatAnswersService } from './chat-answers.service';
import { ChatFlowsController } from './chat-flows.controller';
import { ChatFlowsService } from './chat-flows.service';

/** Global para o AiService consultar o menu antes de acionar a IA. */
@Global()
@Module({
  imports: [BridgeModule],
  controllers: [ChatFlowsController],
  providers: [ChatFlowsService, ChatAnswersService],
  exports: [ChatFlowsService],
})
export class ChatFlowsModule {}
