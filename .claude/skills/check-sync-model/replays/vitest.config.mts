import path from "node:path";

const app = path.resolve(import.meta.dirname, "../../../../app");
const modules = path.join(app, "node_modules");

export default {
  root: app,
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${app}/src/` },
      { find: /^vitest$/, replacement: path.join(modules, "vitest/dist/index.js") },
      {
        find: /^@mzt-tang-athena\/schemas\/sqlite$/,
        replacement: path.join(modules, "@mzt-tang-athena/schemas/dist/sqlite.js"),
      },
      {
        find: /^@mzt-tang-athena\/schemas$/,
        replacement: path.join(modules, "@mzt-tang-athena/schemas/dist/index.js"),
      },
    ],
  },
  test: {
    environment: "node",
    dir: import.meta.dirname,
    include: ["**/*.replay.ts"],
  },
};
