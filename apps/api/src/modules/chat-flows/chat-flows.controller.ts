import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { ChatAnswersService, type AnswerInput } from './chat-answers.service';
import { ChatFlowsService } from './chat-flows.service';
import type { FlowState } from './flow-engine';

@UseGuards(AuthGuard, RolesGuard)
@Controller('chat-flows')
export class ChatFlowsController {
  constructor(
    private readonly service: ChatFlowsService,
    private readonly answers: ChatAnswersService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user.org_id);
  }

  @Get('options')
  options(@CurrentUser() user: AuthUser) {
    return this.service.options(user.org_id);
  }

  @Post()
  @Roles('owner', 'admin', 'manager')
  create(@CurrentUser() user: AuthUser, @Body() body: { name?: string; copy_from?: string }) {
    return this.service.create(user.org_id, body);
  }

  @Post('simulate')
  @HttpCode(HttpStatus.OK)
  simulate(
    @CurrentUser() user: AuthUser,
    @Body() body: { flow_id?: string; draft?: unknown; state?: FlowState | null; text?: string | null; off_hours?: boolean; name?: string },
  ) {
    return this.service.simulate(user.org_id, body);
  }

  @Post('events/:eventId/resolve')
  @Roles('owner', 'admin', 'manager')
  @HttpCode(HttpStatus.NO_CONTENT)
  resolve(@CurrentUser() user: AuthUser, @Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.service.resolveUnmatched(user.org_id, eventId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(user.org_id, id);
  }

  @Get(':id/insights')
  insights(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.insights(user.org_id, id);
  }

  @Get(':id/answers')
  listAnswers(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.answers.list(user.org_id, id);
  }

  @Get(':id/learned')
  learned(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.answers.learned(user.org_id, id);
  }

  @Post(':id/answers')
  @Roles('owner', 'admin', 'manager')
  createAnswer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: AnswerInput) {
    return this.answers.create(user.org_id, id, body);
  }

  @Patch('answers/:answerId')
  @Roles('owner', 'admin', 'manager')
  updateAnswer(@CurrentUser() user: AuthUser, @Param('answerId', ParseUUIDPipe) answerId: string, @Body() body: AnswerInput) {
    return this.answers.update(user.org_id, answerId, body);
  }

  @Delete('answers/:answerId')
  @Roles('owner', 'admin', 'manager')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAnswer(@CurrentUser() user: AuthUser, @Param('answerId', ParseUUIDPipe) answerId: string) {
    return this.answers.remove(user.org_id, answerId);
  }

  @Patch(':id')
  @Roles('owner', 'admin', 'manager')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { name?: string; channel_id?: string | null; draft?: unknown },
  ) {
    return this.service.update(user.org_id, id, body);
  }

  @Post(':id/publish')
  @Roles('owner', 'admin', 'manager')
  @HttpCode(HttpStatus.OK)
  publish(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.publish(user.org_id, id);
  }

  @Post(':id/active')
  @Roles('owner', 'admin', 'manager')
  @HttpCode(HttpStatus.OK)
  setActive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: { active?: boolean }) {
    return this.service.setActive(user.org_id, id, body.active === true);
  }

  @Delete(':id')
  @Roles('owner', 'admin', 'manager')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(user.org_id, id);
  }
}
