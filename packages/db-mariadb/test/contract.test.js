import { describe, it, expect } from 'vitest';
import { runDatabaseContract } from '@das-forge/core/database/contract';
import { createMariadbDatabase } from '../src/index.js';

// The same behaviour contract as SQLite and PostgreSQL; skipped without a MariaDB (see docker-test.ps1 -Mariadb).
const url = process.env.DAS_TEST_MARIADB_URL;
runDatabaseContract({ name: 'mariadb', skip: !url, createDb: () => createMariadbDatabase({ connectionString: url, max: 4 }), runner: { describe, it, expect } });
