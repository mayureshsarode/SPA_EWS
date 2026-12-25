import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "../contexts/auth-context";
import { accessOf, homeFor, type Allow } from "../lib/access";
import { Loading } from "./kit";

/** Sends people who are not signed in to the login page, and others away from pages that are not for them. */
export function ProtectedRoute({ allow, children }: { allow: Allow; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  const access = accessOf(user);
  return allow(access) ? <>{children}</> : <Navigate to={homeFor(access)} replace />;
}
