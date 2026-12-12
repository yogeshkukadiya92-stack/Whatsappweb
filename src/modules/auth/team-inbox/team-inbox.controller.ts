import {
  Body,
  CanActivate,
  Controller,
  DefaultValuePipe,
  ExecutionContext,
  Get,
  Header,
  HttpCode,
  Injectable,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, IsUUID, Length, Matches, MaxLength, ValidateIf } from 'class-validator';
import type { Request } from 'express';
import { MESSAGE_TEXT_MAX_LENGTH } from '../../message/dto/send-message.dto';
import { MessageService } from '../../message/message.service';
import { Public, RequireRole, RequireUnscopedKey } from '../decorators/auth.decorators';
import { ApiKeyRole } from '../entities/api-key.entity';
import { TeamInboxService } from './team-inbox.service';

class AgentLoginDto {
  @IsEmail()
  @MaxLength(190)
  email!: string;

  @IsString()
  @Length(1, 128)
  password!: string;
}

class CreateAgentDto extends AgentLoginDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name!: string;

  @Length(12, 128)
  declare password: string;
}

class AssignChatDto {
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  agentId!: string | null;
}

class TeamInboxReplyDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(MESSAGE_TEXT_MAX_LENGTH)
  text!: string;
}

type AgentRequest = Request & { inboxAgent: { id: string; tokenHash: string } };

@Injectable()
export class TeamInboxAgentGuard implements CanActivate {
  constructor(private readonly inbox: TeamInboxService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AgentRequest>();
    request.inboxAgent = await this.inbox.authenticate(request.headers.authorization);
    return true;
  }
}

@Controller('team-inbox')
export class TeamInboxLoginController {
  constructor(private readonly inbox: TeamInboxService) {}

  @Public()
  @Throttle({ medium: { limit: 5, ttl: 60_000 }, long: { limit: 30, ttl: 3_600_000 } })
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  login(@Body() dto: AgentLoginDto) {
    return this.inbox.login(dto.email, dto.password);
  }
}

@Controller('team-inbox/agent')
@Public()
@UseGuards(TeamInboxAgentGuard)
export class TeamInboxAgentController {
  constructor(
    private readonly inbox: TeamInboxService,
    private readonly messages: MessageService,
  ) {}

  @Post('logout')
  @HttpCode(204)
  logout(@Req() req: AgentRequest) {
    return this.inbox.logout(req.inboxAgent.tokenHash);
  }

  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  listSessions(@Req() req: AgentRequest, @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number) {
    return this.inbox.listSessions(Math.max(0, offset), req.inboxAgent.id);
  }

  @Get('sessions/:sessionId/chats')
  @Header('Cache-Control', 'no-store')
  listChats(
    @Req() req: AgentRequest,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    return this.inbox.listChats(sessionId, Math.max(0, offset), req.inboxAgent.id);
  }

  @Get('sessions/:sessionId/chats/:chatId/history')
  @Header('Cache-Control', 'no-store')
  async history(
    @Req() req: AgentRequest,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('chatId') chatId: string,
  ) {
    await this.inbox.requireAssignment(sessionId, chatId, req.inboxAgent.id);
    const history = await this.messages.getInboxChatHistory(sessionId, chatId);
    await this.inbox.requireAssignment(sessionId, chatId, req.inboxAgent.id);
    return history;
  }

  @Post('sessions/:sessionId/chats/:chatId/reply')
  async reply(
    @Req() req: AgentRequest,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('chatId') chatId: string,
    @Body() dto: TeamInboxReplyDto,
  ) {
    await this.inbox.requireAssignment(sessionId, chatId, req.inboxAgent.id);
    return this.messages.sendText(sessionId, { chatId, text: dto.text });
  }
}

@Controller('team-inbox/admin')
@RequireRole(ApiKeyRole.ADMIN)
@RequireUnscopedKey()
export class TeamInboxAdminController {
  constructor(
    private readonly inbox: TeamInboxService,
    private readonly messages: MessageService,
  ) {}

  @Get('agents')
  listAgents() {
    return this.inbox.listAgents();
  }

  @Post('agents')
  createAgent(@Body() dto: CreateAgentDto) {
    return this.inbox.createAgent(dto.name.trim(), dto.email, dto.password);
  }

  @Patch('agents/:id/deactivate')
  @HttpCode(204)
  deactivateAgent(@Param('id', ParseUUIDPipe) id: string) {
    return this.inbox.deactivateAgent(id);
  }

  @Get('sessions')
  listSessions(@Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number) {
    return this.inbox.listSessions(Math.max(0, offset));
  }

  @Get('sessions/:sessionId/chats')
  listChats(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    return this.inbox.listChats(sessionId, Math.max(0, offset));
  }

  @Get('sessions/:sessionId/chats/:chatId/history')
  history(@Param('sessionId', ParseUUIDPipe) sessionId: string, @Param('chatId') chatId: string) {
    return this.messages.getInboxChatHistory(sessionId, chatId);
  }

  @Post('sessions/:sessionId/chats/:chatId/reply')
  reply(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('chatId') chatId: string,
    @Body() dto: TeamInboxReplyDto,
  ) {
    return this.messages.sendText(sessionId, { chatId, text: dto.text });
  }

  @Put('sessions/:sessionId/chats/:chatId/assignment')
  @HttpCode(204)
  assignChat(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('chatId') chatId: string,
    @Body() dto: AssignChatDto,
  ) {
    return this.inbox.assignChat(sessionId, chatId, dto.agentId);
  }
}
