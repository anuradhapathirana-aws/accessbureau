import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { userFromToken, can, type Permission } from "./auth";
import { AppError } from "./errors";
import { visitorIp } from "./limits";

export async function currentUser() {
  return userFromToken((await cookies()).get("session")?.value);
}
export async function clientIp() {
  return visitorIp((await headers()).get("x-forwarded-for"));
}
export async function requireUser(permission?: Permission) {
  const u = await currentUser();
  if (!u) redirect("/");
  if (permission && !can(u, permission)) redirect("/panel");
  return u;
}
/** Run a form action, then redirect with a success or error message. */
export async function run(back: string, fn: () => Promise<unknown>, ok = "Saved"): Promise<never> {
  let q: string;
  try {
    await fn();
    q = `ok=${encodeURIComponent(ok)}`;
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    q = `error=${encodeURIComponent(e instanceof AppError ? e.message : "Something went wrong. Please try again")}`;
  }
  const [path, part] = back.split("#");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${q}${part ? `#${part}` : ""}`);
}
export type Search = Promise<Record<string, string | undefined>>;
