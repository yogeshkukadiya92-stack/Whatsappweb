import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessageModule } from '../../message/message.module';
import { SessionModule } from '../../session/session.module';
import {
  TeamInboxAdminController,
  TeamInboxAgentController,
  TeamInboxAgentGuard,
  TeamInboxLoginController,
} from './team-inbox.controller';
import { TeamInboxAgent, TeamInboxAssignment } from './team-inbox.entity';
import { TeamInboxService } from './team-inbox.service';

@Module({
  imports: [TypeOrmModule.forFeature([TeamInboxAgent, TeamInboxAssignment], 'main'), SessionModule, MessageModule],
  controllers: [TeamInboxAdminController, TeamInboxAgentController, TeamInboxLoginController],
  providers: [TeamInboxService, TeamInboxAgentGuard],
})
export class TeamInboxModule {}
