import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function createDatabase(path = ':memory:') {
  const sqlite = new DatabaseSync(path);
  sqlite.exec(readFileSync(new URL('../migrations/0001_bot.sql', import.meta.url), 'utf8'));
  return {
    prepare(sql) {
      const statement = sqlite.prepare(sql); let params = [];
      const run = () => {const r = statement.run(...params); return {success: true, meta: {changes: Number(r.changes)}};};
      const wrapped = {bind(...values) {params = values; return wrapped;}, async first() {return statement.get(...params) || null;}, async all() {return {results: statement.all(...params)};}, async run() {return run();}, _run: run}; return wrapped;
    },
    async batch(statements) {sqlite.exec('BEGIN'); try {const results = statements.map(s => s._run()); sqlite.exec('COMMIT'); return results;} catch (e) {sqlite.exec('ROLLBACK'); throw e;}},
    close() {sqlite.close();}
  };
}
