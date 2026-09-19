import {
  type CoreFieldType,
  type Ulid,
} from '@krona/core';
import type { SqlClient, SqlPool, ApplicationTransaction } from './transaction.js';

export interface BaseDirectoryFieldSpec {
  readonly label: string;
  readonly type: CoreFieldType;
  readonly required?: boolean;
}

export interface BaseDirectorySpec {
  readonly name: string;
  readonly fields: readonly BaseDirectoryFieldSpec[];
}

export interface BaseDirectoryField {
  readonly label: string;
  readonly key: string;
  readonly type: CoreFieldType;
  readonly required: boolean;
}

export interface BaseDirectory {
  readonly name: string;
  readonly slug: string;
  readonly fields: readonly BaseDirectoryField[];
}

export interface SeededEntityTypeInfo {
  readonly id: Ulid | string;
  readonly slug: string;
  readonly name: string;
  readonly fieldsCount: number;
}

export interface SeedBaseDirectoriesResult {
  readonly entityTypesCount: number;
  readonly fieldsCount: number;
  readonly entityTypes: readonly SeededEntityTypeInfo[];
}

export interface SeedBaseDirectoriesOptions {
  readonly createId?: () => Ulid;
}

export const BASE_DIRECTORIES: readonly BaseDirectory[] = Object.freeze([]);

export function getBaseDirectories(): readonly BaseDirectory[] {
  throw new Error('не реализовано');
}

export async function seedBaseDirectories(
  _clientOrPool: SqlClient | SqlPool | ApplicationTransaction,
  _tenantId: string,
  _options?: SeedBaseDirectoriesOptions,
): Promise<SeedBaseDirectoriesResult> {
  throw new Error('не реализовано');
}

export async function runSeedBaseDirectoriesCli(
  _env?: NodeJS.ProcessEnv,
): Promise<number> {
  throw new Error('не реализовано');
}
