import { createRun as createCommonRun, defectToError, reportDefectAfterMicrotask, } from "@evolu/common";
export function createRun(deps) {
    const reportDefect = (reported) => {
        const error = defectToError(reported);
        const errorUtils = globalThis
            .ErrorUtils;
        if (errorUtils) {
            errorUtils.reportError(error);
        }
        else {
            reportDefectAfterMicrotask(error);
        }
    };
    return deps === undefined
        ? createCommonRun({ reportDefect })
        : createCommonRun({ reportDefect, ...deps });
}
