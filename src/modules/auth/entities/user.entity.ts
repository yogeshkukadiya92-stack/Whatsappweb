import { mainDateColumnType } from '../../../database/main-column-types';
import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

export enum UserRole {
  ADMIN = 'admin',
  USER = 'user',
}

export enum SubscriptionStatus {
  TRIAL = 'trial',
  ACTIVE = 'active',
  EXPIRED = 'expired',
  CANCELLED = 'cancelled',
}

export enum SubscriptionPlan {
  STARTER = 'starter',
  PRO = 'pro',
  ENTERPRISE = 'enterprise',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 190 })
  email!: string;

  @Index('IDX_users_login_username', { unique: true })
  @Column({ type: 'varchar', length: 100, nullable: true })
  username!: string | null;

  @Index('IDX_users_login_phone', { unique: true })
  @Column({ type: 'varchar', length: 32, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: UserRole.USER,
  })
  role!: UserRole;

  @Column({
    type: 'varchar',
    length: 20,
    default: SubscriptionStatus.TRIAL,
  })
  subscriptionStatus!: SubscriptionStatus;

  @Column({
    type: 'varchar',
    length: 20,
    default: SubscriptionPlan.STARTER,
  })
  plan!: SubscriptionPlan;

  @Column({ type: 'int', default: 1 })
  maxSessions!: number;

  @Column({ type: mainDateColumnType(), nullable: true })
  subscriptionExpiresAt!: Date | null;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  /**
   * Dedicated API key tied to this user account for transparent gateway proxying
   */
  @Column({ type: 'varchar', length: 100, nullable: true })
  apiKeyId!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  features!: string[] | null;

  @CreateDateColumn({ type: mainDateColumnType() })
  createdAt!: Date;

  @UpdateDateColumn({ type: mainDateColumnType() })
  updatedAt!: Date;
}
