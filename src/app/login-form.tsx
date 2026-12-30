"use client";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "./site.css";
import Link from "next/link";
import { useActionState, useState } from "react";
import { loginAction } from "./actions";

const PORTALS = {
  branch: { tab: "Branch", title: "Branch sign in", lead: "For branch managers and branch staff.", reset: "Ask Head Office to reset it." },
  "head-office": { tab: "Head Office", title: "Head Office sign in", lead: "For Head Office staff only.", reset: "Ask the Super Admin to reset it." },
};

/* eslint-disable @next/next/no-img-element */
export function LoginForm({ portal }: { portal: keyof typeof PORTALS }) {
  const [state, action, busy] = useActionState(loginAction, { error: "", email: "" });
  const [shown, setShown] = useState(false);
  const p = PORTALS[portal];
  return (
    <div className="site login">
      <header className="top"><div className="wrap">
        <Link href="/"><img src="/brand/logo.png" alt="Access Bureau" width={290} height={42} /></Link>
      </div></header>
      <main>
        <div className="panel">
          <nav aria-label="Choose where you work">
            {Object.entries(PORTALS).map(([key, x]) =>
              <Link key={key} href={`/${key}/login`} aria-current={key === portal ? "page" : undefined}>{x.tab}</Link>)}
          </nav>
          <form action={action}>
            <h1>{p.title}</h1>
            <p className="lead">{p.lead}</p>
            {state.error && !busy && <div className="msg error" role="alert">{state.error}.
              <small>Branch and Head Office accounts use different tabs. Check that you are on the right one.</small></div>}
            <input type="hidden" name="portal" value={portal} />
            <label>Email<input type="email" name="email" required autoComplete="username" defaultValue={state.email} key={state.email} /></label>
            <label htmlFor="password">Password</label>
            <div className="secret">
              <input id="password" type={shown ? "text" : "password"} name="password" required autoComplete="current-password" />
              <button type="button" onClick={() => setShown(!shown)} aria-pressed={shown} aria-label="Show password">{shown ? "Hide" : "Show"}</button>
            </div>
            <button className="enter" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
            <p className="help"><b>Forgotten your password?</b> {p.reset}</p>
          </form>
        </div>
        <Link className="back" href="/">Back to the website</Link>
      </main>
    </div>
  );
}
