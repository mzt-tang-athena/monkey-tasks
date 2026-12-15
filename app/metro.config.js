const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");
const {
  wrapWithReanimatedMetroConfig,
} = require("react-native-reanimated/metro-config");

const config = getDefaultConfig(__dirname);

// Monorepo: the schemas package lives in the contracts submodule.
const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, "..");

config.watchFolders = [repoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(repoRoot, "contracts", "node_modules"),
];

// The schemas package uses Node-style relative imports written with a
// ".js" extension, for example "./vocabulary.js" beside
// "vocabulary.ts". Metro looks for the literal ".js" file only. For
// relative imports inside the contracts package, strip the extension
// so the TS source resolves.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // The alarm-access native module lives in the project. A build that
  // links node_modules from another checkout would follow a symlink out
  // of the project, so resolve the source path here.
  if (moduleName === "alarm-access") {
    return context.resolveRequest(
      context,
      path.resolve(
        projectRoot,
        "modules",
        "alarm-access",
        platform === "web" ? "index.web.ts" : "index.ts",
      ),
      platform,
    );
  }
  const relative = moduleName.startsWith("./") || moduleName.startsWith("../");
  const inContracts = (context.originModulePath ?? "").includes(
    "contracts/packages/schemas",
  );
  if (relative && inContracts && moduleName.endsWith(".js")) {
    return context.resolveRequest(context, moduleName.slice(0, -3), platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

// expo-sqlite on web runs SQLite as wasm in a worker. The main thread
// talks to it through a SharedArrayBuffer, and a page only gets one when
// it is cross-origin isolated. These headers do that for the dev server.
// serve.py and the tasks server send the same two for the export.
if (!config.resolver.assetExts.includes("wasm")) {
  config.resolver.assetExts.push("wasm");
}
const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const inner = enhanceMiddleware
    ? enhanceMiddleware(middleware, metroServer)
    : middleware;
  return (req, res, next) => {
    res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    return inner(req, res, next);
  };
};

// Worklet errors then carry readable stacks.
module.exports = wrapWithReanimatedMetroConfig(config);
