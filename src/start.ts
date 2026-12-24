import { server } from "./server.ts";
import { homedir } from "node:os";
import { join } from "node:path";
process.umask(0o077);
const port = Number(process.env.WIKI_PORT ?? 4173);
server(process.env.WIKI_HOME ?? join(homedir(), ".personal-wiki")).listen(
  port,
  "127.0.0.1",
  () => console.log("Personal Wiki http://127.0.0.1:" + port),
);
