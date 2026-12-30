import { loginAction } from "./actions";
import { Messages } from "./ui";
export function LoginForm({ portal, title, q }: { portal: string; title: string; q: Record<string, string | undefined> }) {
  return (<>
    <header><a className="brand" href="/">Access Bureau</a></header>
    <main className="narrow"><div className="card">
      <h1>{title}</h1><Messages q={q} />
      <form action={loginAction}>
        <input type="hidden" name="portal" value={portal} />
        <label>Email<input type="email" name="email" required autoComplete="username" /></label>
        <label>Password<input type="password" name="password" required autoComplete="current-password" /></label>
        <button>Sign in</button>
      </form>
    </div></main>
  </>);
}
