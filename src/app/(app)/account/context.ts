import "server-only";

import { redirect } from "next/navigation";

import { signedInContext, type SignedInContext } from "@/server/context";

/**
 * Who is acting on the account and notices pages, and their forms.
 *
 * Unlike the rest of the product these pages stay open to a suspended
 * member: the product sends a suspended member here to read why, and their
 * data, their notices and deleting their account are still theirs. They are
 * also open to someone who has not finished joining, who may want to leave.
 * Only the founder's account, which is not a member, is sent elsewhere.
 */
export async function accountContext(): Promise<SignedInContext> {
  const context = await signedInContext();
  if (context.user.role === "founder") redirect("/founder");
  return context;
}
