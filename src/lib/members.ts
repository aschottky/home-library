import { and, asc, eq } from "drizzle-orm";
import { db, dbReady, libraryMembers, users } from "./db";

/** Whether this person may see the owner's books as a signed-in reader: the owner, or someone they added. */
export async function hasLibraryAccess(userId: number, ownerId: number): Promise<boolean> {
  if (userId === ownerId) return true;
  await dbReady;
  const rows = await db
    .select({ userId: libraryMembers.userId })
    .from(libraryMembers)
    .where(and(eq(libraryMembers.ownerId, ownerId), eq(libraryMembers.userId, userId)));
  return rows.length > 0;
}

/** The people an owner has added. */
export async function listMembers(ownerId: number) {
  await dbReady;
  return db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(libraryMembers)
    .innerJoin(users, eq(libraryMembers.userId, users.id))
    .where(eq(libraryMembers.ownerId, ownerId))
    .orderBy(asc(libraryMembers.createdAt));
}

/** The owners who added this person. */
export async function listSharedWithMe(userId: number) {
  await dbReady;
  return db
    .select({ id: users.id, name: users.name })
    .from(libraryMembers)
    .innerJoin(users, eq(libraryMembers.ownerId, users.id))
    .where(eq(libraryMembers.userId, userId))
    .orderBy(asc(libraryMembers.createdAt));
}

/** The owner's name if this person may see their books, else null. */
export async function findLibraryFor(userId: number, ownerId: number): Promise<{ ownerId: number; ownerName: string } | null> {
  if (!(await hasLibraryAccess(userId, ownerId))) return null;
  const [owner] = await db.select({ ownerId: users.id, ownerName: users.name }).from(users).where(eq(users.id, ownerId));
  return owner ?? null;
}
