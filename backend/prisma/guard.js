// Imported first by every script that deletes or overwrites data.
// Such scripts run only on a database on this computer, so a DATABASE_URL that points
// to the shared cloud database can never be wiped by accident.
// To run one on another server on purpose: ALLOW_SEED_ON=<that server's host name>
require("dotenv/config");

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** Returns the server name when the script must not run on it, otherwise null. */
function blockedHost(databaseUrl, allowedHost) {
  let host = "(no valid DATABASE_URL)";
  try {
    const url = new URL(databaseUrl);
    host = url.searchParams.get("host") || url.hostname; // pg lets ?host= override the address
  } catch {
    return host;
  }
  return LOCAL_HOSTS.includes(host) || host === allowedHost ? null : host;
}

const blocked = blockedHost(process.env.DATABASE_URL, process.env.ALLOW_SEED_ON);
if (blocked) {
  console.error(`Stopped: this script deletes or overwrites data, and DATABASE_URL points to ${blocked}.`);
  console.error("Nothing was changed. Use a database on this computer instead.");
  process.exit(1);
}
