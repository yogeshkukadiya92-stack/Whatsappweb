import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class AddTeamInbox1794640000000 implements MigrationInterface {
  async up(query: QueryRunner): Promise<void> {
    const activeDefault = query.connection.options.type === 'postgres' ? true : 1;
    await query.createTable(
      new Table({
        name: 'team_inbox_agents',
        columns: [
          { name: 'id', type: 'varchar', length: '36', isPrimary: true },
          { name: 'name', type: 'varchar', length: '100' },
          { name: 'email', type: 'varchar', length: '190' },
          { name: 'passwordHash', type: 'varchar', length: '255' },
          { name: 'active', type: 'boolean', default: activeDefault },
          { name: 'tokenHash', type: 'varchar', length: '64', isNullable: true },
          { name: 'tokenExpiresAt', type: 'bigint', isNullable: true },
        ],
      }),
    );
    await query.createIndex(
      'team_inbox_agents',
      new TableIndex({
        name: 'IDX_team_inbox_agent_email',
        columnNames: ['email'],
        isUnique: true,
      }),
    );
    await query.createIndex(
      'team_inbox_agents',
      new TableIndex({
        name: 'IDX_team_inbox_agent_token',
        columnNames: ['tokenHash'],
        isUnique: true,
      }),
    );
    await query.createTable(
      new Table({
        name: 'team_inbox_assignments',
        columns: [
          { name: 'sessionId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'chatId', type: 'varchar', length: '190', isPrimary: true },
          { name: 'agentId', type: 'varchar', length: '36' },
        ],
      }),
    );
    await query.createIndex(
      'team_inbox_assignments',
      new TableIndex({
        name: 'IDX_team_inbox_assignment_agent',
        columnNames: ['agentId', 'sessionId'],
      }),
    );
  }

  async down(query: QueryRunner): Promise<void> {
    await query.dropTable('team_inbox_assignments');
    await query.dropTable('team_inbox_agents');
  }
}
