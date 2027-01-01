import React from "react";
import { whileTheCaseRuns } from "./case-body";

const { act } = React;

Object.assign(React, {
  act: (work: () => unknown) => act(() => whileTheCaseRuns(work) as Promise<void>),
});
