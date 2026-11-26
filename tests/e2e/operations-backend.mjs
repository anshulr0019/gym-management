import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";

const exec = promisify(execFile);
const binary = process.env.OPERATIONS_TEST_PSQL || "psql";
const connection = process.env.OPERATIONS_TEST_DATABASE;

const bootstrap = `
  create schema auth;
  create table auth.users (id uuid primary key, email text unique, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
  $$;
  do $$ begin
    if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
  end $$;
  grant usage on schema auth,public to anon,authenticated,service_role;
`;

const sqlLiteral = (value) => `'${String(value).replaceAll("'", "''")}'`;
const input = (args) => `${sqlLiteral(JSON.stringify(args ?? {}))}::jsonb`;
async function psql(statement) {
  return (await exec(binary, ["--dbname", connection, "-XqAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", statement])).stdout.trim();
}
async function setup(profiles, users) {
  const untouched = await psql("select to_regnamespace('auth') is null and to_regnamespace('ops') is null");
  if (untouched !== "t") throw new Error("OPERATIONS_TEST_DATABASE must point to a fresh, empty test database.");
  await psql(bootstrap);
  const { readdir } = await import("node:fs/promises");
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
    await psql(await readFile(new URL(name, dir), "utf8"));
  }
  for (const [key, profile] of profiles) {
    const user = [...users.values()].find(item => item.id === key);
    await psql(`insert into auth.users values(${sqlLiteral(key)},${sqlLiteral(user.email)},now());
      insert into public.profiles(id,handle,display_name,division,bodyweight_kg,role)
      values(${sqlLiteral(key)},${sqlLiteral(profile.handle)},${sqlLiteral(profile.display_name)},'open',75,${sqlLiteral(profile.role)});`);
  }
  await psql(`insert into ops.staff(profile_id,role) select id,'front_desk' from public.profiles where handle::text='fixture_reception';
    insert into ops.plans(name,duration_unit,duration,price_paise,max_freezes,max_freeze_days)
    values('Past Plan','days',30,90000,1,10);
    update ops.settings set upi='kd-fitness@testupi',opening_paise=12500,address='42 Training Road',phone='+91 90000 10000';`);
}
const names = new Set(["operations_role", "operations_read", "operations_write", "operations_write_attested", "operations_member_qr", "operations_reception_qr", "operations_service", "read_training_journal", "write_training_journal"]);

export async function operationsFixture(profiles, users) {
  if (!connection) return null;
  await setup(profiles, users);
  return async function call(name, args, actor, service) {
    if (!names.has(name)) return null;
    let parameters = "";
    switch (name) {
      case "operations_read": parameters = `${sqlLiteral(args.section)},${input(args.filters)}`; break;
      case "operations_write":
      case "operations_write_attested": parameters = `${sqlLiteral(args.action)},${input(args.payload)},${sqlLiteral(args.request_id)}::uuid${name.endsWith("attested") ? `,${input(args.context)}` : ""}`; break;
      case "operations_service": parameters = `${sqlLiteral(args.action)},${input(args.payload)}`; break;
      case "write_training_journal": parameters = `${sqlLiteral(args.expected_version)}::integer,${input(args.journal_snapshot)}`; break;
    }
    const role = service ? "service_role" : actor ? "authenticated" : "anon";
    const claims = actor ? `set local request.jwt.claim.sub=${sqlLiteral(actor.id)};` : "";
    try {
      const out = await psql(`begin; set local role ${role}; ${claims} select to_jsonb(public.${name}(${parameters})); commit;`);
      return { data: out ? JSON.parse(out) : null, status: 200 };
    } catch (error) {
      const [, code = "XX000", message = "Fixture database error"] = String(error.stderr).match(/ERROR:\s+(\w+):\s+([^\n]+)/) ?? [];
      const status = code === "42501" ? 403 : code === "P0002" ? 404 : code === "P0409" || code === "23505" ? 409 : 400;
      return { data: { code, message }, status };
    }
  };
}
