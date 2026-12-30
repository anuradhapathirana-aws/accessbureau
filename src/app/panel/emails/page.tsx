import { requireUser, type Search } from "../../../lib/web";
import { rows } from "../../../lib/db";
import { emailAction } from "../../actions";
import { Messages, when } from "../../ui";

export default async function Emails({ searchParams }: { searchParams: Search }) {
  await requireUser("emails.manage");
  const templates = await rows("select * from email_templates order by key");
  const sent = await rows("select * from email_notifications order by id desc limit 100");
  const settings = Object.fromEntries((await rows("select * from settings")).map((s) => [s.key, s.value]));
  return (<>
    <h1>Emails</h1><Messages q={await searchParams} />
    <form className="card row" action={emailAction}><input type="hidden" name="op" value="sender" />
      <label>Sender name<input name="name" defaultValue={settings.sender_name} /></label><label>Sender email<input type="email" name="email" defaultValue={settings.sender_email} /></label><button>Save</button></form>
    <div className="card"><h2>Templates</h2>{templates.map((t) => <details key={t.key}><summary>{t.key}{t.enabled ? "" : " (off)"}</summary>
      <form action={emailAction}><input type="hidden" name="op" value="template" /><input type="hidden" name="key" value={t.key} />
        <label>Subject<input name="subject" defaultValue={t.subject} /></label><label>Body<textarea name="body" rows={12} defaultValue={t.body} /></label>
        <label className="check"><input type="checkbox" name="enabled" defaultChecked={t.enabled} />Send this email</label><button>Save</button></form></details>)}</div>
    <div className="card"><h2>Delivery log</h2><table>
      <thead><tr><th>Created</th><th>To</th><th>Subject</th><th>Status</th><th>Sent</th><th /></tr></thead>
      <tbody>{sent.map((m) => <tr key={m.id}><td>{when(m.created_at)}</td><td>{m.to_email}</td><td>{m.subject}<details><summary>View</summary><pre style={{ whiteSpace: "pre-wrap" }}>{m.body}</pre></details></td>
        <td>{m.status}{m.last_error && <><br /><span className="muted">{m.last_error}</span></>}</td><td>{when(m.sent_at)}</td>
        <td>{m.status === "FAILED" && <form action={emailAction}><input type="hidden" name="op" value="retry" /><input type="hidden" name="id" value={m.id} /><button>Retry</button></form>}</td></tr>)}</tbody>
    </table></div>
  </>);
}
