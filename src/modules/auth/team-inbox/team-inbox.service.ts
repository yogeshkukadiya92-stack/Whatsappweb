import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { MoreThan, Repository } from 'typeorm';
import { SessionService } from '../../session/session.service';
import { TeamInboxAgent, TeamInboxAssignment } from './team-inbox.entity';

const deriveKey = promisify(scrypt);
const pageSize = 50;
const tokenLifetimeMs = 12 * 60 * 60 * 1000;
const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class TeamInboxService {
  constructor(
    @InjectRepository(TeamInboxAgent, 'main') private readonly agents: Repository<TeamInboxAgent>,
    @InjectRepository(TeamInboxAssignment, 'main') private readonly assignments: Repository<TeamInboxAssignment>,
    private readonly sessions: SessionService,
  ) {}

  listAgents() {
    return this.agents.find({ order: { name: 'ASC', id: 'ASC' } });
  }

  async createAgent(name: string, email: string, password: string) {
    const id = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const key = (await deriveKey(password, salt, 64)) as Buffer;
    const inserted = await this.agents
      .createQueryBuilder()
      .insert()
      .values({
        id,
        name,
        email: email.toLowerCase(),
        passwordHash: `${salt}:${key.toString('hex')}`,
      })
      .orIgnore()
      .execute();
    // Ignore only the duplicate insert outcome. Confirm the row before returning success.
    if (!inserted.identifiers.length || !(await this.agents.existsBy({ id }))) {
      throw new ConflictException('An agent already uses this email');
    }
    return { id, name, email: email.toLowerCase(), active: true };
  }

  async deactivateAgent(id: string) {
    const result = await this.agents.update(id, { active: false, tokenHash: null, tokenExpiresAt: null });
    if (!result.affected) throw new NotFoundException('Agent not found');
  }

  async login(email: string, password: string) {
    const agent = await this.agents
      .createQueryBuilder('agent')
      .addSelect('agent.passwordHash')
      .where({ email: email.toLowerCase(), active: true })
      .getOne();
    const [salt, expected] = agent?.passwordHash.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
    const key = (await deriveKey(password, salt, 64)) as Buffer;
    if (!timingSafeEqual(key, Buffer.from(expected, 'hex')) || !agent) {
      throw new UnauthorizedException('Invalid agent email or password');
    }

    const token = `inbox_${randomBytes(32).toString('hex')}`;
    const result = await this.agents.update(
      { id: agent.id, active: true },
      {
        tokenHash: tokenDigest(token),
        tokenExpiresAt: String(Date.now() + tokenLifetimeMs),
      },
    );
    if (!result.affected) throw new UnauthorizedException('Agent access is disabled');
    return { token, name: agent.name };
  }

  async authenticate(authorization?: string) {
    const token = authorization?.match(/^Bearer (inbox_[a-f0-9]{64})$/)?.[1];
    if (!token) throw new UnauthorizedException('Sign in to Team Inbox');
    const tokenHash = tokenDigest(token);
    const agent = await this.agents.findOneBy({
      tokenHash,
      tokenExpiresAt: MoreThan(String(Date.now())),
      active: true,
    });
    if (!agent) throw new UnauthorizedException('Your Team Inbox session has ended');
    return { id: agent.id, tokenHash };
  }

  async logout(tokenHash: string) {
    await this.agents.update({ tokenHash }, { tokenHash: null, tokenExpiresAt: null });
  }

  async listSessions(offset: number, agentId?: string) {
    const assignedSessions = agentId
      ? (
          await this.assignments
            .createQueryBuilder('assignment')
            .select('DISTINCT assignment.sessionId', 'id')
            .where({ agentId })
            .getRawMany<{ id: string }>()
        ).map(session => session.id)
      : null;
    if (assignedSessions?.length === 0) return { items: [], nextOffset: null };
    const sessions = await this.sessions.findAll(assignedSessions, { limit: pageSize + 1, offset });
    return this.page(
      sessions.map(({ id, name, status }) => ({ id, name, status })),
      offset,
    );
  }

  async listChats(sessionId: string, offset: number, agentId?: string) {
    const assignments = await this.assignments.findBy(agentId ? { sessionId, agentId } : { sessionId });
    const assignees = new Map(assignments.map(assignment => [assignment.chatId, assignment.agentId]));
    if (agentId && !assignees.size) return { items: [], nextOffset: null };
    const chats = await this.sessions.getChats(
      sessionId,
      { limit: pageSize + 1, offset },
      agentId ? new Set(assignees.keys()) : undefined,
    );
    return this.page(
      chats.map(chat => ({
        id: chat.id,
        name: chat.name,
        timestamp: chat.timestamp,
        lastMessage: chat.lastMessage,
        agentId: assignees.get(chat.id) ?? null,
      })),
      offset,
    );
  }

  async assignChat(sessionId: string, chatId: string, agentId: string | null) {
    const chats = await this.sessions.getChats(sessionId, { limit: 1 }, new Set([chatId]));
    if (!chats.length) throw new NotFoundException('Chat not found');
    if (agentId === null) {
      await this.assignments.delete({ sessionId, chatId });
      return;
    }
    if (!(await this.agents.existsBy({ id: agentId, active: true }))) {
      throw new NotFoundException('Active agent not found');
    }
    await this.assignments.upsert({ sessionId, chatId, agentId }, ['sessionId', 'chatId']);
  }

  async requireAssignment(sessionId: string, chatId: string, agentId: string) {
    if (!(await this.assignments.existsBy({ sessionId, chatId, agentId }))) {
      throw new ForbiddenException('This chat is not assigned to you');
    }
  }

  private page<T>(items: T[], offset: number) {
    return { items: items.slice(0, pageSize), nextOffset: items.length > pageSize ? offset + pageSize : null };
  }
}
