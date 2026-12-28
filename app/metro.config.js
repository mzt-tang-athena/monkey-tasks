const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");
const {
  wrapWithReanimatedMetroConfig,
} = require("react-native-reanimated/metro-config");

const config = getDefaultConfig(__dirname);
const projectRoot = __dirname;
const sqliteWebAlias = "expo-sqlite-web/";
const sqliteWeb = path.join(
  path.dirname(require.resolve("expo-sqlite/package.json")),
  "web",
);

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
  if (platform === "web" && moduleName.startsWith(sqliteWebAlias)) {
    return context.resolveRequest(
      context,
      path.join(sqliteWeb, moduleName.slice(sqliteWebAlias.length)),
      platform,
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};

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
