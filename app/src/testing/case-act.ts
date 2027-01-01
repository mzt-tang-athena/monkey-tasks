import React from "react";
import { whileTheStepRuns } from "./case-step";

const { act } = React;

Object.assign(React, {
  act: (work: () => unknown) => act(() => whileTheStepRuns(work) as Promise<void>),
});
