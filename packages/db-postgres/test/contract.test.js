import { describe, it, expect } from 'vitest';
import { runDatabaseContract } from '@das-forge/core/database/contract';
import { openTestDb, pgConfigured } from './support/pg-test-db.js';

// The same behaviour contract as SQLite and MariaDB; skipped without a PostgreSQL (see docker-test.ps1 -Postgres).
runDatabaseContract({ name: 'postgres', skip: !pgConfigured, createDb: () => openTestDb(), runner: { describe, it, expect } });
