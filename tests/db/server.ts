// 테스트 전용 Postgres 서버. 임시 폴더의 서버 하나를 계속 재사용하고, 끝나면 멈추기만 한다.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const BIN = process.env.PG_BIN ?? "/usr/lib/postgresql/16/bin";
const DIR = join(tmpdir(), "office-test-pg");
const DATA = join(DIR, "data");
const isRoot = process.getuid?.() === 0;

/** Postgres는 root로 실행할 수 없어서, root일 때는 postgres 사용자로 실행한다. */
const run = (cmd: string, args: string[]) =>
  isRoot
    ? execFileSync("runuser", ["-u", "postgres", "--", join(BIN, cmd), ...args], { stdio: "ignore", cwd: "/" })
    : execFileSync(join(BIN, cmd), args, { stdio: "ignore" });

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export default async function setup() {
  if (!existsSync(DIR)) {
    mkdirSync(DIR, { mode: 0o700 });
    if (isRoot) execFileSync("chown", ["postgres", DIR]);
  }
  if (!existsSync(join(DATA, "PG_VERSION")))
    run("initdb", ["-D", DATA, "-A", "trust", "-U", "postgres", "--locale=C", "-E", "UTF8"]);

  const port = await freePort();
  run("pg_ctl", ["-D", DATA, "-w", "-l", join(DIR, "log"), "-o",
    `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${DIR} -c fsync=off -c max_connections=300`, "start"]);
  process.env.OFFICE_TEST_PG_PORT = String(port);

  const c = new pg.Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres" });
  await c.connect();
  const { rows } = await c.query("select rolname from pg_roles");
  const have = new Set(rows.map((r) => r.rolname));
  for (const [role, options] of [["anon", ""], ["authenticated", ""], ["service_role", "bypassrls"]])
    if (!have.has(role)) await c.query(`create role ${role} nologin ${options}`);
  await c.end();

  return () => {
    run("pg_ctl", ["-D", DATA, "-m", "fast", "-w", "stop"]);
  };
}
