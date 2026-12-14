var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { assertNonNullable, createConsole, createConsoleStoreOutput, createBroadcastChannel, createMessageChannel, createMessagePort, createRandomBytes, createSharedWorker, createUnknownError, createWebSocket, createWorker, defectToError, waitForAbort, } from "@evolu/common";
import { consoleEntryOrErrorBroadcastChannelName, createEvoluDeps as createCommonEvoluDeps, initSharedWorker, startDbWorker, } from "@evolu/common/local-first";
import { lockManager } from "./LockManager.js";
import { createRun } from "./Task.js";
let sharedWorkerSelf = null;
export const createEvoluDeps = (deps) => {
    const createWorkerRun = () => {
        const consoleStoreOutput = createConsoleStoreOutput();
        const workerConsole = createConsole({
            output: consoleStoreOutput,
            ...(deps.console && { level: deps.console.getLevel() }),
        });
        return createRun({
            console: workerConsole,
            consoleStoreOutputEntry: consoleStoreOutput.entry,
            createBroadcastChannel,
            createMessageChannel,
            createMessagePort,
            createWebSocket,
            createSqliteDriver: deps.createSqliteDriver,
            deleteDatabaseFiles: deps.deleteDatabaseFiles,
            lockManager,
            randomBytes: createRandomBytes(),
            ...(deps.evolu7DatabaseExists && {
                evolu7DatabaseExists: deps.evolu7DatabaseExists,
            }),
            ...(deps.waitForDatabaseRelease && {
                waitForDatabaseRelease: deps.waitForDatabaseRelease,
            }),
            ...(deps.xChaCha20Poly1305 && {
                xChaCha20Poly1305: deps.xChaCha20Poly1305,
            }),
        });
    };
    const createDbWorker = () => createWorker((self) => {
        const dbWorkerRun = createWorkerRun();
        void dbWorkerRun(startDbWorker(self));
    });
    const createStoredWorker = () => {
        if (sharedWorkerSelf) {
            const channel = createMessageChannel();
            assertNonNullable(sharedWorkerSelf.onConnect);
            sharedWorkerSelf.onConnect(channel.port2);
            return {
                port: channel.port1,
                [Symbol.dispose]: () => {
                    channel[Symbol.dispose]();
                },
            };
        }
        return createSharedWorker((self) => {
            const tabPorts = new Set();
            const workerSelf = {
                onConnect: null,
                [Symbol.dispose]: () => {
                    self[Symbol.dispose]();
                },
            };
            self.onConnect = (port) => {
                tabPorts.add(port);
                assertNonNullable(workerSelf.onConnect);
                workerSelf.onConnect(port);
            };
            sharedWorkerSelf = self;
            const sharedWorkerRun = createWorkerRun();
            void sharedWorkerRun(async (run) => {
                const env_1 = { stack: [], error: void 0, hasError: false };
                try {
                    const _onAbort = __addDisposableResource(env_1, run.onAbort((abortError) => {
                        const env_2 = { stack: [], error: void 0, hasError: false };
                        try {
                            sharedWorkerSelf = null;
                            for (const port of tabPorts)
                                port[Symbol.dispose]();
                            const errors = __addDisposableResource(env_2, createBroadcastChannel(consoleEntryOrErrorBroadcastChannelName), false);
                            errors.postMessage({
                                type: "Error",
                                error: createUnknownError(defectToError(abortError)),
                            });
                        }
                        catch (e_2) {
                            env_2.error = e_2;
                            env_2.hasError = true;
                        }
                        finally {
                            __disposeResources(env_2);
                        }
                    }), false);
                    const _ = __addDisposableResource(env_1, await run.ok(initSharedWorker(workerSelf)), true);
                    return await run(waitForAbort);
                }
                catch (e_1) {
                    env_1.error = e_1;
                    env_1.hasError = true;
                }
                finally {
                    const result_1 = __disposeResources(env_1);
                    if (result_1)
                        await result_1;
                }
            });
        });
    };
    return createCommonEvoluDeps({
        ...deps,
        createDbWorker,
        createBroadcastChannel,
        createMessageChannel,
        createStoredWorker,
        getDevicePersistence: () => Promise.resolve("Persisted"),
        lockManager,
        reloadApp: deps.reloadApp,
    });
};
