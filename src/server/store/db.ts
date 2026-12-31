import { DatabaseSync } from 'node:sqlite';
import type { AgentId, LogEntry, Memory } from '../../shared/types.ts';

/**
 * セーブデータ（SQLite）。
 * 記憶・ログ・世界の状態は、開いたままの1つのトランザクションに書きため、save() でまとめて確定する。
 * 途中で落ちても、最後に save() した時点へそろって戻るので、記憶と世界が食い違わない。
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS memories (
  id          INTEGER PRIMARY KEY,
  agent_id    TEXT    NOT NULL,
  level       INTEGER NOT NULL CHECK (level IN (0, 1, 2)),
  kind        TEXT    NOT NULL,
  source      TEXT    NOT NULL,
  day_from    INTEGER NOT NULL,
  day_to      INTEGER NOT NULL,
  minute      INTEGER NOT NULL,
  text        TEXT    NOT NULL,
  importance  INTEGER NOT NULL CHECK (importance BETWEEN 1 AND 10),
  about       TEXT    NOT NULL DEFAULT '[]',
  topic       TEXT,
  digested_by INTEGER REFERENCES memories(id)
);
CREATE INDEX IF NOT EXISTS memories_active ON memories (agent_id, digested_by, level);
CREATE INDEX IF NOT EXISTS memories_topic ON memories (agent_id, topic);

CREATE TABLE IF NOT EXISTS events (
  id      INTEGER PRIMARY KEY,
  day     INTEGER NOT NULL,
  minute  INTEGER NOT NULL,
  kind    TEXT    NOT NULL,
  text    TEXT    NOT NULL,
  payload TEXT    NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS snapshots (
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  saved_at TEXT    NOT NULL,
  day      INTEGER NOT NULL,
  state    TEXT    NOT NULL
);
`;

const SCHEMA_VERSION = 1;
/** 開いている間、書き込みの鍵を持ち続ける。同じファイルを二重に開くと、2つ目はここで失敗する */
const BEGIN = 'BEGIN IMMEDIATE';

type Row = Record<string, unknown>;

function toMemory(row: Row): Memory {
  return {
    id: Number(row.id),
    agentId: String(row.agent_id),
    level: Number(row.level) as Memory['level'],
    kind: row.kind as Memory['kind'],
    source: row.source as Memory['source'],
    dayFrom: Number(row.day_from),
    dayTo: Number(row.day_to),
    minute: Number(row.minute),
    text: String(row.text),
    importance: Number(row.importance),
    about: JSON.parse(String(row.about)) as AgentId[],
    topic: row.topic === null ? null : String(row.topic),
    digestedBy: row.digested_by === null ? null : Number(row.digested_by),
  };
}

export class SaveFile {
  #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    try {
      this.#prepare();
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  #prepare(): void {
    this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    const version = Number(this.#db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
    if (version > SCHEMA_VERSION) {
      throw new Error(`セーブデータの形式（${version}）が新しすぎて読めません。アプリを更新してください`);
    }
    this.#db.exec(BEGIN);
    this.#db.exec(SCHEMA);
    this.#db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }

  // ---- 記憶 ----

  addMemory(m: Omit<Memory, 'id'>): number {
    const result = this.#db
      .prepare(
        `INSERT INTO memories (agent_id, level, kind, source, day_from, day_to, minute, text, importance, about, topic, digested_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        m.agentId, m.level, m.kind, m.source, m.dayFrom, m.dayTo, Math.floor(m.minute), m.text,
        m.importance, JSON.stringify(m.about), m.topic, m.digestedBy,
      );
    return Number(result.lastInsertRowid);
  }

  hasTopic(agentId: AgentId, topic: string): boolean {
    return this.#db.prepare('SELECT 1 FROM memories WHERE agent_id = ? AND topic = ? LIMIT 1').get(agentId, topic) !== undefined;
  }

  /** まだ要約されていない出来事。古い順 */
  eventsOfDay(agentId: AgentId, day: number): Memory[] {
    return this.#db
      .prepare('SELECT * FROM memories WHERE agent_id = ? AND level = 0 AND day_to = ? AND digested_by IS NULL ORDER BY id')
      .all(agentId, day)
      .map(toMemory);
  }

  /** 現役の記憶に、要約済みでも印象の強い出来事（importance が高く、最近のもの）を加えて返す */
  activeMemories(agentId: AgentId, vividImportance: number, vividSince: number): Memory[] {
    return this.#db
      .prepare(
        `SELECT * FROM memories WHERE agent_id = ?
         AND (digested_by IS NULL OR (level = 0 AND importance >= ? AND day_to >= ?)) ORDER BY id`,
      )
      .all(agentId, vividImportance, vividSince)
      .map(toMemory);
  }

  recentTopics(agentId: AgentId, sinceDay: number, minImportance: number): Memory[] {
    return this.#db
      .prepare(
        `SELECT * FROM memories WHERE agent_id = ? AND level = 0 AND topic IS NOT NULL AND day_to >= ? AND importance >= ?
         ORDER BY importance DESC, id DESC`,
      )
      .all(agentId, sinceDay, minImportance)
      .map(toMemory);
  }

  strongestEvents(agentId: AgentId, limit: number): Memory[] {
    return this.#db
      .prepare('SELECT * FROM memories WHERE agent_id = ? AND level = 0 ORDER BY importance DESC, id DESC LIMIT ?')
      .all(agentId, limit)
      .map(toMemory);
  }

  /** 画面に出す記憶。新しい順 */
  listMemories(agentId: AgentId, limit: number): Memory[] {
    return this.#db
      .prepare('SELECT * FROM memories WHERE agent_id = ? ORDER BY id DESC LIMIT ?')
      .all(agentId, limit)
      .map(toMemory);
  }

  markDigested(ids: number[], by: number): void {
    const update = this.#db.prepare('UPDATE memories SET digested_by = ? WHERE id = ?');
    for (const id of ids) update.run(by, id);
  }

  /** 代役の要約を、LLM が書いた日記に差し替える */
  rewriteMemory(id: number, text: string, source: Memory['source']): void {
    this.#db.prepare('UPDATE memories SET text = ?, source = ? WHERE id = ?').run(text, source, id);
  }

  deleteMemory(id: number): void {
    this.#db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  }

  // ---- 画面のログ ----

  addLog(entry: Omit<LogEntry, 'id'>): LogEntry {
    const result = this.#db
      .prepare('INSERT INTO events (day, minute, kind, text, payload) VALUES (?, ?, ?, ?, ?)')
      .run(entry.day, Math.floor(entry.minute), entry.kind, entry.text, JSON.stringify({ lines: entry.lines, by: entry.by }));
    return { ...entry, id: Number(result.lastInsertRowid) };
  }

  /** 古い順に返す */
  recentLogs(limit: number): LogEntry[] {
    return this.#db
      .prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?')
      .all(limit)
      .map((row: Row) => {
        const payload = JSON.parse(String(row.payload)) as Pick<LogEntry, 'lines' | 'by'>;
        return {
          id: Number(row.id),
          day: Number(row.day),
          minute: Number(row.minute),
          kind: row.kind as LogEntry['kind'],
          text: String(row.text),
          lines: payload.lines ?? [],
          by: payload.by ?? null,
        };
      })
      .reverse();
  }

  // ---- 世界の状態 ----

  loadState(): string | null {
    const row = this.#db.prepare('SELECT state FROM snapshots WHERE id = 1').get();
    return row ? String(row.state) : null;
  }

  /** ここまでの記憶・ログ・世界の状態を、まとめて確定する */
  save(state: string, day: number): void {
    this.#db
      .prepare('INSERT OR REPLACE INTO snapshots (id, saved_at, day, state) VALUES (1, ?, ?, ?)')
      .run(new Date().toISOString(), day, state);
    this.#db.exec('COMMIT');
    this.#db.exec(BEGIN);
  }

  /** 確定していない分は捨てて閉じる。先に save() を呼ぶこと */
  close(): void {
    this.#db.exec('ROLLBACK');
    this.#db.close();
  }
}
