import { Suspense } from "react";
import { addFlag, deleteFlag, logOut, updateFlag } from "@/lib/actions";
import { isAdmin, requireUser } from "@/lib/auth";
import { aiLimits } from "@/lib/ai/budget";
import { listFlags } from "@/lib/queries";
import FlagToggle from "@/components/FlagToggle";
import People from "@/components/People";
import ShareLink from "@/components/ShareLink";
import { listMembers } from "@/lib/members";
import { getOwnShareLink } from "@/lib/share";
import { spendSummary } from "@/lib/ai/track";
import { DEFAULTS, parseConfig } from "@/lib/ai/usage";

export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Suspense fallback={null}>
        <Account />
      </Suspense>
      <section id="share" className="scroll-mt-4 space-y-2">
        <h2 className="font-medium">Share your library</h2>
        <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
          <Share />
        </Suspense>
      </section>
      <section id="people" className="scroll-mt-4 space-y-2">
        <h2 className="font-medium">People in your library</h2>
        <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
          <Members />
        </Suspense>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">AI usage</h2>
        <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
          <Spend />
        </Suspense>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Content flags</h2>
        <p className="text-sm text-muted">
          Every scanned book is checked against the flags that are switched on, before you add it. Flagged books show a warning on the
          scan screen, in the library and on the book page. Checks use what the model knows about the book plus its catalogue description, so
          treat them as a prompt to look closer, not a verdict.
        </p>
        <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
          <FlagList />
        </Suspense>
        <form action={addFlag} className="card space-y-2">
          <h3 className="font-medium">Add a custom flag</h3>
          <label>
            <span className="label">Label</span>
            <input name="label" required placeholder="e.g. Talking animals" className="input" />
          </label>
          <label>
            <span className="label">What counts</span>
            <input name="criteria" required placeholder="Describe what should trigger this flag" className="input" />
          </label>
          <button className="btn btn-primary w-full">Add flag</button>
        </form>
      </section>
    </div>
  );
}

async function Account() {
  const user = await requireUser();
  return (
    <section className="card flex items-center justify-between gap-3 text-sm">
      <span>
        <span className="font-medium">{user.name || "Your account"}</span>
        <span className="block text-xs text-muted">{user.email}</span>
      </span>
      <form action={logOut}>
        <button className="btn">Sign out</button>
      </form>
    </section>
  );
}

async function Share() {
  const user = await requireUser();
  const link = await getOwnShareLink(user.id);
  return <ShareLink initial={{ enabled: link?.enabled ?? false, token: link?.token ?? null }} />;
}

async function Members() {
  const user = await requireUser();
  return <People members={await listMembers(user.id)} />;
}

async function FlagList() {
  const user = await requireUser();
  const flags = await listFlags(user.id);
  return (
    <ul className="space-y-2">
      {flags.map((f) => (
        <li key={f.id} className="card">
          <details>
            <summary className="flex cursor-pointer items-center gap-3">
              <FlagToggle id={f.id} enabled={f.enabled} />
              <span className="flex-1">
                <span className="font-medium">{f.label}</span>
                <span className="block text-xs text-muted">{f.criteria}</span>
              </span>
            </summary>
            <form action={updateFlag.bind(null, f.id)} className="mt-3 space-y-2">
              <input name="label" defaultValue={f.label} className="input" />
              <textarea name="criteria" defaultValue={f.criteria} className="input" rows={2} />
              <div className="flex gap-2">
                <button className="btn flex-1">Save</button>
                <button className="btn btn-danger" formAction={deleteFlag.bind(null, f.id)}>
                  Delete
                </button>
              </div>
            </form>
          </details>
        </li>
      ))}
    </ul>
  );
}

async function Spend() {
  const user = await requireUser();
  const s = await spendSummary(user.id);
  const limits = aiLimits();
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const cfg = (f: "identify" | "assess" | "wall") => {
    const c = parseConfig(process.env[`AI_${f.toUpperCase()}`], DEFAULTS[f]);
    return `${c.model.replace("claude-", "")}${c.effort ? ` / ${c.effort}` : ""}${c.thinking === "off" ? " / no thinking" : ""}`;
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <Cell label="24 h" v={s.today} />
        <Cell label="30 days" v={s.month} />
        <Cell label="all time" v={s.all} />
      </div>
      {s.byFeature.length > 0 && (
        <div className="card text-sm">
          <table className="w-full">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th>Feature</th>
                <th>Model</th>
                <th className="text-right">Calls</th>
                <th className="text-right">Avg</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {s.byFeature.map((r) => (
                <tr key={r.feature + r.model}>
                  <td>{r.feature}</td>
                  <td className="text-muted">{r.model.replace("claude-", "")}</td>
                  <td className="text-right">{r.calls}</td>
                  <td className="text-right">${r.avgUsd.toFixed(4)}</td>
                  <td className="text-right">${r.usd.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">
        Current models: photo {cfg("identify")} · content check {cfg("assess")} · wall {cfg("wall")}. Change with the AI_IDENTIFY, AI_ASSESS and AI_WALL environment variables.
      </p>
      <p className="text-xs text-muted">
        {isAdmin(user)
          ? `Admin: no per-user limits. Site-wide limit ${usd(limits.globalDailyUsd)} in 24 hours.`
          : `Limits: ${usd(limits.userDailyUsd)} or ${limits.userDailyCalls} calls in 24 hours, ${usd(limits.userMonthlyUsd)} in 30 days.`}
      </p>
    </div>
  );
}

function Cell({ label, v }: { label: string; v: { calls: number; usd: number } }) {
  return (
    <div className="card py-2 text-center">
      <div className="text-xl font-semibold">${v.usd.toFixed(2)}</div>
      <div className="text-xs text-muted">
        {label} · {v.calls} call{v.calls === 1 ? "" : "s"}
      </div>
    </div>
  );
}
