import { Global, Module } from '@nestjs/common';
import { ChatFlowsController } from './chat-flows.controller';
import { ChatFlowsService } from './chat-flows.service';

/** Global para o AiService consultar o menu antes de acionar a IA. */
@Global()
@Module({
  controllers: [ChatFlowsController],
  providers: [ChatFlowsService],
  exports: [ChatFlowsService],
})
export class ChatFlowsModule {}
