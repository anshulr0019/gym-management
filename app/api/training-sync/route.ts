import { canPost, session } from "@/lib/auth/session";
import { body, dbFailure, failure, HttpError, json } from "@/lib/http";
import { journalRequest, maxJournalBytes } from "@/lib/training/snapshot";

async function journalActor() {
  const actor = await session();
  if (!actor || !canPost(actor.profile)) throw new HttpError(403, "Sign in as an active member to sync your journal.");
  return actor;
}

export async function GET() {
  try {
    const { db, user } = await journalActor();
    const { data, error } = await db.rpc("read_training_journal");
    if (error) dbFailure(error);
    return json({ ...data, accountId: user.id });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const { db, user } = await journalActor();
    const input = await body(request, journalRequest, maxJournalBytes);
    if (input.accountId !== user.id) throw new HttpError(403, "The signed-in account changed. Reload Profile and try again.");
    const { data, error } = await db.rpc("write_training_journal", {
      expected_version: input.version, journal_snapshot: input.snapshot,
    });
    if (error) dbFailure(error);
    return json(data);
  } catch (error) {
    return failure(error);
  }
}
