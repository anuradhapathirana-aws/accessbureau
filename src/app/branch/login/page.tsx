import { LoginForm } from "../../login-form";
import type { Search } from "../../../lib/web";
export default async function Page({ searchParams }: { searchParams: Search }) {
  return <LoginForm portal="branch" title="Branch sign in" q={await searchParams} />;
}
