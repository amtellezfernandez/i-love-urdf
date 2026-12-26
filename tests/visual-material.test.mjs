import test from "node:test";
import assert from "node:assert/strict";
import { lib, browserLib } from "./helpers/loadDist.mjs";

test("visual material references resolve against robot definitions, including later definitions", () => {
  const xml = `<robot name="demo">
    <link name="base"><visual><geometry><box size="1 1 1"/></geometry>
      <material name="paint"/><material name="trim"/>
    </visual></link>
    <material name="paint"><color rgba="0.5   0.25&#9;1 0.4"/><texture filename="paint.png"/></material>
  </robot>`;
  const visual = lib.parseURDF(xml).document.querySelector("visual");
  assert.deepEqual(browserLib.resolveVisualMaterial(visual), {
    name: "paint", color: "#8040ff", rgba: [0.5, 0.25, 1, 0.4], texture: "paint.png",
  });
  assert.equal(lib.parseLinkData(xml, "base").visuals[0].materialColor, "#8040ff");
});

test("inline paint wins and unresolved references do not invent a color", () => {
  const xml = `<robot name="demo"><material name="paint"><color rgba="0 1 0 1"/></material>
    <link name="base"><visual><material name="paint"><color rgba="1 0 0"/></material></visual>
      <visual><material name="ID2"/><material name="ID4"/></visual>
      <visual><material><color rgba="invalid 1 0 1"/></material></visual></link></robot>`;
  const visuals = lib.parseURDF(xml).document.querySelectorAll("visual");
  assert.deepEqual(lib.resolveVisualMaterial(visuals[0]).rgba, [1, 0, 0, 1]);
  assert.equal(lib.resolveVisualMaterial(visuals[1]).rgba, null);
  assert.equal(lib.resolveVisualMaterial(visuals[2]).color, null);
});
