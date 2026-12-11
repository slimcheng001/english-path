import { loadConfig, inspectConfig } from "./config.mjs";
import { openDatabase } from "./db.mjs";
import { createProvider } from "./provider.mjs";
import { createServer } from "./app.mjs";

const config = loadConfig({ rootDir: process.cwd() });
const inspection = inspectConfig(config);

console.log(
  JSON.stringify({
    level: "info",
    msg: "english-path-api starting",
    nodeEnv: config.nodeEnv,
    host: config.host,
    port: config.port,
    aiProvider: inspection.aiProvider,
    aiModel: inspection.aiModel,
    dbPath: config.dbPath
  })
);
for (const note of inspection.notes) console.log(JSON.stringify({ level: "warn", msg: note }));
if (inspection.problems.length) {
  for (const problem of inspection.problems) console.error(JSON.stringify({ level: "error", msg: problem }));
  process.exit(1);
}

const db = openDatabase(config.dbPath);
const provider = createProvider(config);
const { server } = createServer({ db, config, provider });

server.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      level: "info",
      msg: "english-path-api listening",
      url: `http://${config.host}:${config.port}`,
      health: `http://${config.host}:${config.port}/api/health`
    })
  );
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  server.close(() => {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
