// Sign-in codes for local dev: `pnpm auth:code [+256... | email]`
// Codes live in the better-auth `verification` table; value is "code:sendCount".
import { spawnSync } from "node:child_process";

// Email codes are stored as "sign-in-otp-<email>"; phone codes under the number itself.
const who = process.argv[2]?.replace(/[^+\w@.-]/g, "");
const where = who ? `where identifier like '%${who}'` : "";

const sql = `
select identifier,
       left(value, 6) as code,
       "createdAt",
       "expiresAt",
       now() < "expiresAt" as still_valid
from verification
${where}
order by "createdAt" desc
limit 5;`;

const result = spawnSync(
  "docker",
  ["exec", "phronesis-postgres-1", "psql", "-U", "phronesis", "-d", "phronesis", "-c", sql],
  { stdio: "inherit" }
);

process.exit(result.status ?? 1);
