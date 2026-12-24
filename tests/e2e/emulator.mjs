// 브라우저 확인용 Supabase 흉내. 로그인과 표 읽기, 함수 호출만 받아서 실제 마이그레이션을 적용한 Postgres로 넘긴다.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import pg from "pg";
import startPostgres from "../db/server.ts";

const ROOT = join(import.meta.dirname, "../..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
export const ACCOUNT = { email: "ceo@example.com", password: "only-for-this-test" };

export async function startEmulator() {
  const stopPostgres = await startPostgres();
  const connect = async (database) => {
    const c = new pg.Client({ host: "127.0.0.1", port: Number(process.env.OFFICE_TEST_PG_PORT), user: "postgres", database });
    await c.connect();
    return c;
  };
  const name = `e2e_${randomUUID().replaceAll("-", "")}`;
  const root = await connect("postgres");
  await root.query(`create database ${name}`);
  await root.end();
  const admin = await connect(name);
  await admin.query(readFileSync(join(ROOT, "tests/db/auth-stub.sql"), "utf8"));
  const dir = join(ROOT, "supabase/migrations");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) await admin.query(readFileSync(join(dir, f), "utf8"));
  const userId = randomUUID();
  await admin.query("insert into auth.users values ($1)", [userId]);
  const user = await connect(name);
  await user.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await user.query("set role authenticated");
  const guest = await connect(name);
  await guest.query("set role anon");

  // 연결이 하나라서 요청을 차례로 처리한다
  let last = Promise.resolve();
  const query = (sql, values, headers) => (last = last.catch(() => {}).then(async () => {
    // 로그인 토큰이 없는 요청은 PostgREST처럼 anon으로 처리하고 헤더를 넘긴다
    if (headers.authorization?.startsWith("Bearer eyJ")) return user.query(sql, values);
    await guest.query("select set_config('request.headers', $1, false)", [JSON.stringify(headers)]);
    return guest.query(sql, values);
  }));

  let dist;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(status === 204 ? "" : JSON.stringify(body)); };
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      if (url.pathname === "/auth/v1/token") {
        if (body.email !== ACCOUNT.email || body.password !== ACCOUNT.password) return send(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
        const now = Math.floor(Date.now() / 1000);
        const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
        const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp: now + 3600 })}.${part("test")}`;
        return send(200, { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "test", user: { id: userId, aud: "authenticated", email: ACCOUNT.email } });
      }
      if (url.pathname === "/auth/v1/logout") return send(204);
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const fn = pg.escapeIdentifier(url.pathname.slice(13));
        const keys = Object.keys(body);
        const values = keys.map((k) => (body[k] !== null && typeof body[k] === "object" ? JSON.stringify(body[k]) : body[k]));
        const { rows } = await query(`select to_jsonb(r) as r from public.${fn}(${keys.map((k, i) => `${pg.escapeIdentifier(k)} => $${i + 1}`)}) r`, values, req.headers);
        return send(200, rows[0]?.r ?? null);
      }
      if (url.pathname.startsWith("/rest/v1/")) {
        const q = url.searchParams;
        const columns = q.get("select").split(",").map((c) => (c.endsWith("::text") ? `${c} as ${c.slice(0, -6)}` : c)).join(", ");
        const { rows } = await query(`select coalesce(jsonb_agg(to_jsonb(t)), '[]') as r from (select ${columns} from public.${pg.escapeIdentifier(url.pathname.slice(9))}
          order by ${pg.escapeIdentifier(q.get("order").split(".")[0])} limit $1 offset $2) t`, [Number(q.get("limit") ?? 1000), Number(q.get("offset") ?? 0)], req.headers);
        return send(200, rows[0].r);
      }
      const file = url.pathname === "/" ? "/index.html" : url.pathname;
      const content = readFileSync(join(dist, file)); // 이 컴퓨터 안에서만 여는 테스트 서버다
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(content);
    } catch (e) {
      if (e.code === "ENOENT") return send(404, { message: "not found" });
      send(e.code === "P0001" ? 400 : 500, { code: e.code, message: e.message, details: e.detail ?? null, hint: null });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    admin,
    serve(path) { dist = path; },
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await Promise.all([admin.end(), user.end(), guest.end()]);
      stopPostgres();
    },
  };
}
