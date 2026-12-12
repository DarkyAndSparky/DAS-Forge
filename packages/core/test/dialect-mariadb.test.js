import { describe, it, expect } from 'vitest';
import { translate } from '../src/database/index.js';

const t = (s) => translate(s, 'mariadb');

describe('dialect: mariadb', () => {
  it('keeps placeholders and ordinary statements', () => {
    expect(t('SELECT * FROM users WHERE id = ? AND name = ?')).toBe('SELECT * FROM users WHERE id = ? AND name = ?');
  });
  it('rewrites time, integer and identity', () => {
    expect(t("CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, n INTEGER, at TEXT DEFAULT (datetime('now')), b BLOB)"))
      .toBe("CREATE TABLE a (id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, n BIGINT, at TEXT DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%d %H:%i:%s')), b LONGBLOB)");
  });
  it('gives key TEXT columns a length, and leaves other TEXT alone', () => {
    const r = t('CREATE TABLE s (id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES u(id), email TEXT UNIQUE, note TEXT, a TEXT, b TEXT, UNIQUE (a, b))');
    expect(r).toContain('id VARCHAR(191) PRIMARY KEY');
    expect(r).toContain('user VARCHAR(191) NOT NULL REFERENCES');
    expect(r).toContain('email VARCHAR(191) UNIQUE');
    expect(r).toContain('note TEXT');
    expect(r).toContain('a VARCHAR(191)');
    expect(r).toContain('b VARCHAR(191)');
  });
  it('commas inside defaults and quoted text do not break the column split', () => {
    const r = t("CREATE TABLE q (k TEXT PRIMARY KEY, v TEXT DEFAULT 'a,b(', w TEXT CHECK (w IN ('x','y')), PRIMARY KEY (k))");
    expect(r).toContain('k VARCHAR(191) PRIMARY KEY');
    expect(r).toContain("v TEXT DEFAULT 'a,b('");
    expect(r).toContain('w TEXT CHECK');
  });
  it('INSERT OR IGNORE / OR REPLACE / ON CONFLICT', () => {
    expect(t('INSERT OR IGNORE INTO a (x) VALUES (?)')).toBe('INSERT IGNORE INTO a (x) VALUES (?)');
    expect(t('INSERT OR REPLACE INTO a (x) VALUES (?)')).toBe('REPLACE INTO a (x) VALUES (?)');
    expect(t('INSERT INTO a (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, n = excluded.n'))
      .toBe('INSERT INTO a (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v), n = VALUES(n)');
    expect(t('INSERT INTO a (k) VALUES (?) ON CONFLICT(k) DO NOTHING')).toBe('INSERT IGNORE INTO a (k) VALUES (?)');
    expect(t('INSERT INTO a (k) VALUES (?) ON CONFLICT DO NOTHING;')).toBe('INSERT IGNORE INTO a (k) VALUES (?)');
  });
  it('drops COLLATE NOCASE (the default collation is case-insensitive) but not quoted text', () => {
    expect(t('CREATE TABLE c (n TEXT COLLATE NOCASE)')).toBe('CREATE TABLE c (n TEXT)');
    expect(t("SELECT 'COLLATE NOCASE' FROM c")).toBe("SELECT 'COLLATE NOCASE' FROM c");
  });
  it('leaves postgres and sqlite untouched by this branch', () => {
    expect(translate('SELECT ?', 'sqlite')).toBe('SELECT ?');
    expect(translate('SELECT ?', 'postgres')).toBe('SELECT $1');
  });
  it('INSERT ... DEFAULT VALUES becomes () VALUES ()', () => {
    expect(translate('INSERT INTO ct_t DEFAULT VALUES', 'mariadb')).toBe('INSERT INTO ct_t () VALUES ()');
    expect(translate('INSERT OR IGNORE INTO t DEFAULT VALUES', 'mariadb')).toBe('INSERT IGNORE INTO t () VALUES ()');
  });
});
