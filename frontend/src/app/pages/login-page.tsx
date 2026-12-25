import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { BarChart3 } from "lucide-react";
import { useAuth } from "../contexts/auth-context";
import { accessOf, homeFor } from "../lib/access";
import { Button, Card, Field, Input, Notice, Select } from "../components/kit";
import { ThemeToggle } from "../components/theme-toggle";

// Invented accounts from docs/DEMO_ACCOUNTS.md. Remove them here before the app holds real students.
const DEMO_PASSWORD = "spaews123";
const DEMO_ACCOUNTS = [
  ["system.admin", "Super admin"],
  ["ce.admin", "Department admin, CE"],
  ["sarang.achyut.joshi", "HOD, CE"],
  ["sarika.abhijeet.pawar", "Class coordinator, mentor and teacher, CE"],
  ["balwant.ambadas.sonkamble", "Mentor and teacher, CE"],
  ["anupama.ganesh.phakatkar", "Mentor only, CE"],
  ["f24ce001", "Student, CE"],
  ["f25ad001", "Student, First Year"],
];

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  if (user && !busy) return <Navigate to={homeFor(accessOf(user))} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const signedIn = await login(form.email, form.password);
      navigate(from ?? homeFor(accessOf(signedIn)), { replace: true });
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <span className="inline-flex w-12 h-12 rounded-xl bg-indigo-600 text-white items-center justify-center"><BarChart3 className="w-6 h-6" /></span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">Sign in to SPA-EWS</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Student performance and early warning</p>
        </div>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            {error && <Notice tone="red">{error}</Notice>}
            <Field label="College email or PRN">
              <Input required autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Password">
              <Input required type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Button type="submit" kind="primary" busy={busy} className="w-full">Sign in</Button>
            <button type="button" onClick={() => setHelp(!help)} className="block mx-auto text-sm text-indigo-600 dark:text-indigo-400 hover:underline">Forgot password?</button>
            {help && <Notice>Ask your department admin to help you with your account.</Notice>}
          </form>
        </Card>
        <Card>
          <Field label="Try a demo account" hint="These people are invented. Choosing one fills in the login.">
            <Select value="" onChange={(e) => setForm({ email: `${e.target.value}@spa-ews.edu.in`, password: DEMO_PASSWORD })}>
              <option value="" disabled>Choose a role</option>
              {DEMO_ACCOUNTS.map(([login, role]) => <option key={login} value={login}>{role}</option>)}
            </Select>
          </Field>
        </Card>
      </div>
    </div>
  );
}
