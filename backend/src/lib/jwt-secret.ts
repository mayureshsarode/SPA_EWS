import path from "path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../.env"), quiet: true });

function loadJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set in production");
  }
  console.warn("⚠️  JWT_SECRET not set — using an insecure development secret");
  return "spa-ews-dev-secret";
}

export const JWT_SECRET = loadJwtSecret();
