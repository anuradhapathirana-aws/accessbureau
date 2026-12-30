import { LoginForm } from "../../login-form";
import type { Search } from "../../../lib/web";
export default async function Page({ searchParams }: { searchParams: Search }) {
  return <LoginForm portal="head-office" title="Head Office sign in" q={await searchParams} />;
}
