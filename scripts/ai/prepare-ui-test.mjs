import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = join(tmpdir(), "jabotios-copilot-3718-ui");
mkdirSync(join(directory, "supabase"), { recursive: true });
const config = readFileSync("supabase/config.toml", "utf8")
  .replace(/project_id = "[^"]+"/u, 'project_id = "jabotios-copilot-3718-ui"')
  .replace(/port = 54321/u, "port = 64621")
  .replace(/port = 54322/u, "port = 64622")
  .replace(/shadow_port = 54320/u, "shadow_port = 64620")
  .replace(/127\.0\.0\.1:3100/gu, "127.0.0.1:3298");
writeFileSync(join(directory, "supabase/config.toml"), config);
console.log(directory);
