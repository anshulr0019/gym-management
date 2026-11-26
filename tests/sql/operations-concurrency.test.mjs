import { test } from "node:test";
import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomInt, randomUUID } from "node:crypto";

const execute = promisify(execFile);
const connection = process.env.OPERATIONS_TEST_DATABASE;
const literal = value => `'${String(value).replaceAll("'", "''")}'`;

async function sql(statement) {
  const result = await execute(process.env.OPERATIONS_TEST_PSQL || "psql", ["--dbname", connection, "-XqAt", "-v", "ON_ERROR_STOP=1", "-c", statement]);
  return result.stdout.trim().split("\n").at(-1);
}

test("concurrent front desk billing shares one gapless financial-year sequence", { skip: !connection }, async () => {
  const database = await sql("select current_database()");
  assert.match(database, /(?:test|qa|e2e)/i, "Use a migrated disposable test database.");
  const existing = await sql("select count(*) from ops.invoices");
  assert.equal(existing, "0", "Use an empty invoice ledger.");
  const owner = randomUUID();
  const deskA = randomUUID();
  const deskB = randomUUID();
  const plan = randomUUID();
  const members = Array.from({ length: 24 }, () => randomUUID());
  await sql(`
    insert into auth.users(id,email) values ${[owner, deskA, deskB].map(id => `(${literal(id)},${literal(id + "@fixture.invalid")})`).join(",")};
    insert into public.profiles(id,handle,display_name,division,bodyweight_kg,role)
      values (${literal(owner)},'concurrency_owner','Concurrency Owner','open',75,'owner'),
        (${literal(deskA)},'concurrency_desk_a','Concurrency Desk A','open',75,'member'),
        (${literal(deskB)},'concurrency_desk_b','Concurrency Desk B','open',75,'member');
    insert into ops.staff(profile_id,role) values (${literal(deskA)},'front_desk'),(${literal(deskB)},'front_desk');
    insert into ops.plans(id,name,duration_unit,duration,price_paise) values (${literal(plan)},'Concurrency Plan','days',31,100000);
    insert into ops.members(id,member_code,full_name,phone,joined_on)
      values ${members.map((id, index) => `(${literal(id)},'CON-${index}',${literal("Concurrency Member " + index)},'+919' || ${literal("81" + String(randomInt(0, 99999)).padStart(5, "0") + String(index).padStart(2, "0"))},ops.today())`).join(",")};
  `);
  const jobs = await Promise.allSettled(members.map((id, index) => sql(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub=${literal(index % 2 ? deskA : deskB)};
    select public.operations_write('membership.sell',
      jsonb_build_object('member_id',${literal(id)},'plan_id',${literal(plan)},'paid_paise',100000,'mode','card'),gen_random_uuid())->>'number';
    commit;
  `)));
  for (const job of jobs) assert.equal(job.status, "fulfilled", job.status === "rejected" ? String(job.reason) : "");
  const serials = jobs.map(job => Number(job.value.split("/").at(-1))).sort((a, b) => a - b);
  assert.deepEqual(serials, Array.from({ length: 24 }, (_, index) => index + 1));
  assert.equal(await sql("select last_number from ops.invoice_counters"), "24");
  const attempt = (amount) => sql(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub=${literal(deskA)};
    select public.operations_write('invoice.other',jsonb_build_object('member_id',${literal(members[0])},
      'item','Rollback test','amount_paise',10000,'paid_paise',${amount},'mode','card'),gen_random_uuid())->>'number';
    commit;
  `);
  await assert.rejects(attempt(11000), /Payment exceeds the outstanding balance/);
  assert.equal(await sql("select last_number from ops.invoice_counters"), "24");
  assert.match(await attempt(10000), /\/0025$/);
});
