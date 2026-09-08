/**
 * The slice of `node:sqlite` this folder uses.
 *
 * Node 22.5 shipped the module; @types/node here is 20.19.43 and does not know
 * it exists, so without this file `npm run typecheck` fails with «Cannot find
 * module 'node:sqlite'» on a module that is very much there. Declaring it is
 * cheaper than bumping @types/node, which every file in the repo would feel.
 *
 * It lives under tools/ on purpose. An ambient `declare module` applies to every
 * file of the TypeScript project that includes it: tsconfig.node.json includes
 * tools/**\/*, tsconfig.web.json does not — it lists only src/renderer/src,
 * src/shared and src/preload/index.d.ts. So the renderer never learns that
 * node:sqlite exists, and rule 1 of the CLAUDE.md stays enforced by the
 * compiler. Moving this file into src/shared would quietly hand the renderer a
 * database module.
 *
 * Why node:sqlite and not better-sqlite3: better-sqlite3 is compiled for
 * Electron's ABI, and anything that runs under `tsx` runs on plain Node — the
 * NODE_MODULE_VERSION trap of the CLAUDE.md. node:sqlite comes with the runtime
 * and has no ABI to mismatch.
 */
declare module 'node:sqlite' {
  type SqlValue = string | number | bigint | null | Uint8Array

  class StatementSync {
    run(...params: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint }
    get<T = Record<string, SqlValue>>(...params: SqlValue[]): T | undefined
    all<T = Record<string, SqlValue>>(...params: SqlValue[]): T[]
  }

  class DatabaseSync {
    constructor(path: string, options?: { readOnly?: boolean })
    prepare(sql: string): StatementSync
    exec(sql: string): void
    close(): void
  }

  export { DatabaseSync, StatementSync }
}
