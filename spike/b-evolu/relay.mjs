import { startRelay, rssKB, relayDbBytes, logger, sleep, RELAY_PORT, EVIDENCE } from "./lib.mjs";

const log = logger("relay");
const relay = await startRelay({ fresh: true, log });
await sleep(3000);
log(`measured idle RSS after 3s: ${rssKB(relay.pid)} kB`);
log(`measured relay db files: ${JSON.stringify(relayDbBytes())}`);
const r = await fetch(`http://127.0.0.1:${RELAY_PORT}/health`);
log(`GET /health -> ${r.status}`);
await relay.stop();
log("this script starts and stops the relay. merge-proof, import, bench start it themselves.");
await log.end();
