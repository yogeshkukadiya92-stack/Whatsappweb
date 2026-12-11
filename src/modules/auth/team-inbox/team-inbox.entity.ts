import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('team_inbox_agents')
export class TeamInboxAgent {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Index('IDX_team_inbox_agent_email', { unique: true })
  @Column({ type: 'varchar', length: 190 })
  email!: string;

  @Column({ type: 'varchar', length: 255, select: false })
  passwordHash!: string;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Index('IDX_team_inbox_agent_token', { unique: true })
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  tokenHash!: string | null;

  @Column({ type: 'bigint', nullable: true, select: false })
  tokenExpiresAt!: string | null;
}

@Entity('team_inbox_assignments')
@Index('IDX_team_inbox_assignment_agent', ['agentId', 'sessionId'])
export class TeamInboxAssignment {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  sessionId!: string;

  @PrimaryColumn({ type: 'varchar', length: 190 })
  chatId!: string;

  @Column({ type: 'varchar', length: 36 })
  agentId!: string;
}
