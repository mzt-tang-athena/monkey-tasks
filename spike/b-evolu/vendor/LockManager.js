const createLockManagerPonyfill = ({ clientId = "in-memory-main-thread", } = {}) => {
    const heldLocksByName = new Map();
    const pendingRequestsByName = new Map();
    const processPendingRequests = (name) => {
        const pendingRequests = pendingRequestsByName.get(name);
        if (pendingRequests == null || pendingRequests.length === 0)
            return;
        const heldLocks = heldLocksByName.get(name) ?? [];
        const hasExclusiveLock = heldLocks.some((lock) => lock.mode === "exclusive");
        if (hasExclusiveLock)
            return;
        if (heldLocks.length === 0) {
            const nextRequest = pendingRequests[0];
            if (nextRequest.mode === "exclusive") {
                grantPendingRequest(name, pendingRequests.shift());
            }
            else {
                while (pendingRequests[0]?.mode === "shared") {
                    grantPendingRequest(name, pendingRequests.shift());
                }
            }
        }
        else {
            while (pendingRequests[0]?.mode === "shared") {
                grantPendingRequest(name, pendingRequests.shift());
            }
        }
        cleanupNameState(name);
    };
    const grantPendingRequest = (name, pendingRequest) => {
        const heldLocks = heldLocksByName.get(name) ?? [];
        const heldLock = {
            clientId,
            mode: pendingRequest.mode,
            name,
            reject: pendingRequest.reject,
        };
        heldLocks.push(heldLock);
        heldLocksByName.set(name, heldLocks);
        pendingRequest.phase = "granted";
        void Promise.resolve()
            .then(() => {
            if (pendingRequest.signal?.aborted) {
                pendingRequest.phase = "settled";
                pendingRequest.signal.removeEventListener("abort", pendingRequest.abort);
                releaseHeldLock(name, heldLock);
                return;
            }
            pendingRequest.signal?.removeEventListener("abort", pendingRequest.abort);
            pendingRequest.phase = "running";
            return Promise.resolve(pendingRequest.callback({ mode: pendingRequest.mode, name }));
        })
            .then((value) => {
            if (pendingRequest.phase === "settled")
                return;
            pendingRequest.phase = "settled";
            releaseHeldLock(name, heldLock);
            pendingRequest.resolve(value);
        }, (error) => {
            pendingRequest.phase = "settled";
            releaseHeldLock(name, heldLock);
            pendingRequest.reject(error);
        });
    };
    const releaseHeldLock = (name, heldLock) => {
        const currentHeldLocks = heldLocksByName.get(name) ?? [];
        heldLocksByName.set(name, currentHeldLocks.filter((lock) => lock !== heldLock));
        cleanupNameState(name);
        processPendingRequests(name);
    };
    const stealLocks = (name) => {
        const heldLocks = heldLocksByName.get(name) ?? [];
        if (heldLocks.length === 0)
            return;
        heldLocksByName.delete(name);
        for (const heldLock of heldLocks) {
            heldLock.reject(createAbortError());
        }
    };
    const cleanupNameState = (name) => {
        if (heldLocksByName.get(name)?.length === 0) {
            heldLocksByName.delete(name);
        }
        if (pendingRequestsByName.get(name)?.length === 0) {
            pendingRequestsByName.delete(name);
        }
    };
    const removePendingRequest = (name, pendingRequest) => {
        const pendingRequests = pendingRequestsByName.get(name);
        pendingRequestsByName.set(name, pendingRequests.filter((request) => request !== pendingRequest));
        cleanupNameState(name);
        processPendingRequests(name);
    };
    const canGrantImmediately = (name, mode) => {
        const pendingRequests = pendingRequestsByName.get(name);
        if (pendingRequests != null && pendingRequests.length > 0) {
            return false;
        }
        const heldLocks = heldLocksByName.get(name) ?? [];
        if (mode === "exclusive") {
            return heldLocks.length === 0;
        }
        return heldLocks.every((lock) => lock.mode === "shared");
    };
    return {
        request: (name, optionsOrCallback, maybeCallback) => {
            const [options, callback] = normalizeRequestArguments(optionsOrCallback, maybeCallback);
            const mode = options.mode ?? "exclusive";
            if (name.startsWith("-")) {
                return Promise.reject(createNotSupportedError());
            }
            if (options.ifAvailable && options.steal) {
                return Promise.reject(createNotSupportedError());
            }
            if (options.steal && mode !== "exclusive") {
                return Promise.reject(createNotSupportedError());
            }
            if (options.signal != null && (options.ifAvailable || options.steal)) {
                return Promise.reject(createNotSupportedError());
            }
            if (options.signal?.aborted) {
                return Promise.reject(options.signal.reason);
            }
            if (options.ifAvailable && !canGrantImmediately(name, mode)) {
                return Promise.resolve().then(() => Promise.resolve(callback(null)));
            }
            return new Promise((resolve, reject) => {
                const pendingRequest = {
                    abort: () => {
                        if (pendingRequest.phase === "queued") {
                            pendingRequest.phase = "settled";
                            removePendingRequest(name, pendingRequest);
                            reject(options.signal.reason);
                            return;
                        }
                        pendingRequest.phase = "settled";
                        reject(options.signal.reason);
                    },
                    callback,
                    mode,
                    name,
                    phase: "queued",
                    reject,
                    resolve,
                    ...(options.signal == null ? {} : { signal: options.signal }),
                };
                if (options.signal != null) {
                    options.signal.addEventListener("abort", pendingRequest.abort, {
                        once: true,
                    });
                }
                const pendingRequests = pendingRequestsByName.get(name) ?? [];
                if (options.steal) {
                    stealLocks(name);
                    pendingRequests.unshift(pendingRequest);
                }
                else {
                    pendingRequests.push(pendingRequest);
                }
                pendingRequestsByName.set(name, pendingRequests);
                processPendingRequests(name);
            });
        },
        query: () => {
            const held = Array.from(heldLocksByName.values())
                .flat()
                .map(({ clientId, mode, name }) => ({ clientId, mode, name }));
            const pending = Array.from(pendingRequestsByName.values())
                .flat()
                .map(({ mode, name }) => ({
                clientId,
                mode,
                name,
            }));
            return Promise.resolve({ held, pending });
        },
    };
};
export const lockManager = /*#__PURE__*/ createLockManagerPonyfill({
    clientId: "react-native-main-thread",
});
const normalizeRequestArguments = (optionsOrCallback, maybeCallback) => typeof optionsOrCallback === "function"
    ? [{}, optionsOrCallback]
    : [optionsOrCallback, maybeCallback];
const createAbortError = () => createNamedError("AbortError", "The request was aborted.");
const createNotSupportedError = () => createNamedError("NotSupportedError", "The operation is not supported.");
const createNamedError = (name, message) => {
    const error = new Error(message);
    error.name = name;
    return error;
};
