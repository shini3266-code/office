import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { expect } from "vitest";

// date는 문자열 그대로 비교한다. (기본 동작은 기기 시간대의 Date로 바꾼다)
pg.types.setTypeParser(1082, (v) => v);

const MIGRATIONS = join(import.meta.dirname, "../../supabase/migrations");

export type User = { id: string; db: pg.Client };
export type Db = {
  admin: pg.Client;
  /** 로그인한 사용자 연결. 같은 id로 여러 번 부르면 연결이 여러 개 생긴다. */
  as(userId: string): Promise<pg.Client>;
  /** 로그인하지 않은 연결. PostgREST처럼 요청 헤더를 넘긴다. */
  guest(headers?: Record<string, string>): Promise<pg.Client>;
  /** 새 사용자 */
  user(): Promise<User>;
  stop(): Promise<void>;
};

/** 테스트 파일마다 새 데이터베이스를 만들고 마이그레이션을 순서대로 적용한다. */
export async function startDb(): Promise<Db> {
  const open: pg.Client[] = [];
  const connect = async (database: string) => {
    const c = new pg.Client({
      host: "127.0.0.1", port: Number(process.env.OFFICE_TEST_PG_PORT), user: "postgres", database,
    });
    await c.connect();
    open.push(c);
    return c;
  };
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await (await connect("postgres")).query(`create database ${name}`);

  const admin = await connect(name);
  await admin.query(readFileSync(join(import.meta.dirname, "auth-stub.sql"), "utf8"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort())
    await admin.query(readFileSync(join(MIGRATIONS, f), "utf8"));

  const as = async (userId: string) => {
    const c = await connect(name);
    await c.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await c.query("set role authenticated");
    return c;
  };
  const guest = async (headers: Record<string, string> = {}) => {
    const c = await connect(name);
    await c.query("select set_config('request.headers', $1, false)", [JSON.stringify(headers)]);
    await c.query("set role anon");
    return c;
  };
  const user = async () => {
    const id = randomUUID();
    await admin.query("insert into auth.users values ($1)", [id]);
    return { id, db: await as(id) };
  };
  return { admin, as, guest, user, stop: async () => { await Promise.all(open.map((c) => c.end())); } };
}

/** Supabase의 rpc()처럼 이름 붙은 인자로 함수를 부른다. */
export async function rpc(client: pg.Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const keys = Object.keys(args);
  const values = keys.map((k) => {
    const v = args[k];
    return v !== null && typeof v === "object" ? JSON.stringify(v) : v;
  });
  const sql = `select to_jsonb(r) as r from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) r`;
  return (await client.query(sql, values)).rows[0]?.r;
}

export async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(() => null, (e: Error) => e);
  expect(error?.message ?? "성공함").toBe(code);
}
