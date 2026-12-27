import test from "node:test";
import assert from "node:assert/strict";

import { lib } from "./helpers/loadDist.mjs";

const URDF = `
<robot name="effort_limits">
  <link name="base" />
  <link name="positive_child" />
  <link name="missing_child" />
  <link name="zero_child" />
  <link name="negative_child" />
  <link name="invalid_child" />
  <joint name="positive" type="revolute">
    <parent link="base" /><child link="positive_child" />
    <limit lower="-1" upper="1" effort="12.5" />
  </joint>
  <joint name="missing" type="prismatic">
    <parent link="base" /><child link="missing_child" />
    <limit lower="0" upper="1" />
  </joint>
  <joint name="zero" type="revolute">
    <parent link="base" /><child link="zero_child" />
    <limit lower="-1" upper="1" effort="0" />
  </joint>
  <joint name="negative" type="revolute">
    <parent link="base" /><child link="negative_child" />
    <limit lower="-1" upper="1" effort="-2" />
  </joint>
  <joint name="invalid" type="revolute">
    <parent link="base" /><child link="invalid_child" />
    <limit lower="-1" upper="1" effort="12N" />
  </joint>
</robot>`;

test("joint limits expose only positive finite effort values", () => {
  const limits = lib.parseJointLimitsFromURDF(URDF);

  assert.equal(limits.positive.effort, 12.5);
  for (const name of ["missing", "zero", "negative", "invalid"]) {
    assert.equal(Object.hasOwn(limits[name], "effort"), false, `${name} effort remains absent`);
  }
});

test("analyzeUrdf carries parsed effort through jointLimits", () => {
  const analysis = lib.analyzeUrdf(URDF);

  assert.equal(analysis.jointLimits.positive.effort, 12.5);
  assert.equal(Object.hasOwn(analysis.jointLimits.missing, "effort"), false);
});
