import test from "node:test";
import assert from "node:assert/strict";

import { lib } from "./helpers/loadDist.mjs";

test("clampJointValue clamps bounds, sorts reversed limits, and uses fallback", () => {
  assert.equal(lib.clampJointValue(4, -2, 3), 3);
  assert.equal(lib.clampJointValue(-4, 3, -2), -2);
  assert.equal(lib.clampJointValue(Number.NaN, -2, 3, 1.25), 1.25);
  assert.equal(lib.clampJointValue(7, undefined, undefined), 7);
  assert.equal(lib.clampJointValue(-5, 2, undefined), 2);
  assert.equal(lib.clampJointValue(5, undefined, -1), -1);
});

test("resolveJointPose applies precedence, clamps bounded joints, and handles continuous/fixed", () => {
  const joints = [
    { id: "supplied", type: "revolute", lower: -2, upper: -0.8, initial: -1.5 },
    { id: "previous", type: "prismatic", lower: 0.1, upper: 2, initial: 0.5 },
    { id: "initial", type: "revolute", lower: -3, upper: 3, initial: 1.2 },
    { id: "zero", type: "revolute", lower: -3, upper: 3 },
    { id: "missing", type: "revolute", lower: -3, upper: 3 },
    { id: "lowerOnly", type: "prismatic", lower: 0.1 },
    { id: "upperOnly", type: "prismatic", upper: -0.1 },
    { id: "continuous", type: "continuous", lower: -1, upper: 1, initial: 2 },
    { id: "fixed", type: "fixed", initial: 8 },
  ];

  assert.deepEqual(
    lib.resolveJointPose(
      joints,
      { supplied: 4, previous: Infinity, initial: Number.NaN, zero: -99, lowerOnly: -4,
        upperOnly: 4, continuous: 12, fixed: 4, unknown: 9 },
      { supplied: -1, previous: 0.7, initial: Number.NaN, zero: 0.4, missing: Number.NaN,
        lowerOnly: -2, upperOnly: 2, continuous: -6, fixed: 9 }
    ),
    {
      supplied: -0.8,
      previous: 0.7,
      initial: 1.2,
      zero: -3,
      missing: 0,
      lowerOnly: 0.1,
      upperOnly: -0.1,
      continuous: 12,
      fixed: 0,
    }
  );
});

test("resolveJointPose uses prototype-like joint ids as ordinary own keys", () => {
  const ids = ["__proto__", "constructor", "toString"];
  const values = Object.fromEntries(ids.map((id, index) => [id, index + 1]));
  const pose = lib.resolveJointPose(ids.map((id) => ({ id, type: "continuous" })), values);

  assert.deepEqual(Object.keys(pose).sort(), [...ids].sort());
  assert.equal(Object.hasOwn(pose, "__proto__"), true);
  assert.equal(pose.__proto__, 1);
  assert.equal(pose.constructor, 2);
  assert.equal(pose.toString, 3);
});

test("resolveJointPose evaluates mimic chains in any order and ignores mimic inputs", () => {
  const joints = [
    { id: "tip", type: "revolute", lower: -10, upper: 10,
      mimic: { joint: "middle", multiplier: 2, offset: 1 } },
    { id: "middle", type: "prismatic", lower: 0, upper: 4,
      mimic: { joint: "source", multiplier: -2, offset: 1 } },
    { id: "source", type: "revolute", lower: -2, upper: 2, initial: 0.5 },
  ];

  assert.deepEqual(lib.resolveJointPose(joints, { source: -1, middle: 99, tip: 99 }), {
    tip: 7,
    middle: 3,
    source: -1,
  });
});

test("resolveJointPose breaks mimic cycles with each joint's own fallback pose", () => {
  const joints = [
    { id: "cycleA", type: "revolute", initial: 2, mimic: { joint: "cycleB" } },
    { id: "cycleB", type: "revolute", initial: -2, mimic: { joint: "cycleA" } },
  ];

  assert.deepEqual(lib.resolveJointPose(joints, { cycleA: 1 }), {
    cycleA: 2,
    cycleB: -2,
  });
});
