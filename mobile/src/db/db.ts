/** Interfaccia minima sul database: expo-sqlite nell'app, better-sqlite3 nei test. */
export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: any[]): Promise<void>;
  all<T>(sql: string, params?: any[]): Promise<T[]>;
}
