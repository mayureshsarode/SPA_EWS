import { httpError } from "./http-error";

export const PASSWORD_MIN_LENGTH = 8;

export function assertStrongPassword(password: unknown) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    throw httpError(400, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }
}
