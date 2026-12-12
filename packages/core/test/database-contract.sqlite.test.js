import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { runDatabaseContract } from '../src/database/contract.js';

runDatabaseContract({ name: 'sqlite', createDb: () => createSqliteAdapter({ file: ':memory:' }), runner: { describe, it, expect } });
