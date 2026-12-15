import { Clock } from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import { createDbTaskStore, type FaultPoint } from "@/stores/tasks/db-store";
import { dbOps } from "./db-store-ops";

const [file, opName, point] = process.argv.slice(2);
const op = dbOps[opName];
const db = openSqlite(file);
const store = createDbTaskStore(
  async () => ({ db, clock: new Clock(db, "phone") }),
  {
    ringsAt: () => true,
    fault: (reached: FaultPoint) => {
      if (reached === point) {
        process.kill(process.pid, "SIGKILL");
      }
    },
  },
);
void op.run(store, db).then(() => {
  console.log("finished without a kill");
});
