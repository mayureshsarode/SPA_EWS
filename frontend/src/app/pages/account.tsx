import { useState } from "react";
import { Button, Card, Field, FormActions, FormGrid, Input, Page, send, useAction } from "../components/kit";
import { useAuth } from "../contexts/auth-context";
import { accessOf, isFaculty, isStaff, roleName } from "../lib/access";

const TOPICS = [
  { id: "attendance", label: "Attendance", hint: "When the attendance of one of my students becomes low" },
  { id: "marks", label: "Marks", hint: "When the marks of one of my students become low" },
];

export function AccountPage() {
  const { user, refresh } = useAuth();
  const access = accessOf(user);
  const { busy, run } = useAction();
  const [name, setName] = useState(user?.name ?? "");
  const [prefs, setPrefs] = useState<Record<string, boolean>>(user?.notificationPrefs ?? {});
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "", again: "" });
  const different = password.again !== "" && password.again !== password.newPassword;

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => send("PUT", "/faculty/me/profile", { name }), "Name saved")) await refresh();
  };
  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const { again: _again, ...body } = password;
    if (await run(() => send("PUT", "/auth/change-password", body), "Password changed")) setPassword({ currentPassword: "", newPassword: "", again: "" });
  };
  const box = (id: "currentPassword" | "newPassword" | "again", label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input required type="password" minLength={id === "currentPassword" ? undefined : 8} autoComplete={id === "currentPassword" ? "current-password" : "new-password"} value={password[id]} onChange={(e) => setPassword({ ...password, [id]: e.target.value })} />
    </Field>
  );

  return (
    <Page title="My account" hint={`${user?.email}, ${roleName(access)}`}>
      {isStaff(access) && (
        <Card title="Name">
          <form onSubmit={saveName}>
            <FormGrid><Field label="Full name"><Input required value={name} onChange={(e) => setName(e.target.value)} /></Field></FormGrid>
            <FormActions><Button type="submit" kind="primary" busy={busy}>Save name</Button></FormActions>
          </form>
        </Card>
      )}
      {isFaculty(access) && (
        <Card title="Notifications" hint="Choose what appears under the bell">
          <div className="space-y-3">
            {TOPICS.map((t) => (
              <label key={t.id} className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
                <input type="checkbox" className="mt-1 accent-indigo-600" checked={prefs[t.id] !== false} onChange={(e) => setPrefs({ ...prefs, [t.id]: e.target.checked })} />
                <span><span className="font-medium text-slate-900 dark:text-white">{t.label}</span><br />{t.hint}</span>
              </label>
            ))}
          </div>
          <FormActions><Button kind="primary" busy={busy} onClick={() => run(() => send("PUT", "/faculty/me/profile", { notificationPrefs: prefs }), "Notifications saved")}>Save notifications</Button></FormActions>
        </Card>
      )}
      <Card title="Password">
        <form onSubmit={savePassword}>
          <FormGrid>
            {box("currentPassword", "Current password")}
            <span className="hidden sm:block" />
            {box("newPassword", "New password", "At least 8 characters")}
            {box("again", "New password again", different ? "The two new passwords are different" : undefined)}
          </FormGrid>
          <FormActions><Button type="submit" kind="primary" busy={busy} disabled={different}>Change password</Button></FormActions>
        </form>
      </Card>
    </Page>
  );
}
