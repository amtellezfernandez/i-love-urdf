import test from "node:test";
import assert from "node:assert/strict";

import { browserLib, lib } from "./helpers/loadDist.mjs";

const HINGE = 3;
const SLIDE = 2;
const FREE = 0;
const BALL = 1;
const MESH = 7;

function makeCompiledModel({ bodies, joints = [], geoms = [], meshes = [] }) {
  const qpos0 = [];
  const jointQpos = joints.map((joint) => {
    const address = qpos0.length;
    qpos0.push(...(joint.qpos0 ?? (joint.type === FREE ? [0, 0, 0, 1, 0, 0, 0] : joint.type === BALL ? [1, 0, 0, 0] : [0])));
    return address;
  });
  const model = {
    nbody: bodies.length,
    njnt: joints.length,
    ngeom: geoms.length,
    nmesh: meshes.length,
    nmat: 0,
    body_parentid: Int32Array.from(bodies.map((body) => body.parentId)),
    body_pos: Float64Array.from(bodies.flatMap((body) => body.pos ?? [0, 0, 0])),
    body_quat: Float64Array.from(bodies.flatMap((body) => body.quat ?? [1, 0, 0, 0])),
    body_mass: Float64Array.from(bodies.map((body) => body.mass ?? 0)),
    body_inertia: Float64Array.from(bodies.flatMap((body) => body.inertia ?? [0, 0, 0])),
    body_ipos: Float64Array.from(bodies.flatMap((body) => body.ipos ?? [0, 0, 0])),
    body_iquat: Float64Array.from(bodies.flatMap((body) => body.iquat ?? [1, 0, 0, 0])),
    jnt_bodyid: Int32Array.from(joints.map((joint) => joint.bodyId)),
    jnt_type: Int32Array.from(joints.map((joint) => joint.type)),
    jnt_qposadr: Int32Array.from(jointQpos),
    jnt_axis: Float64Array.from(joints.flatMap((joint) => joint.axis ?? [0, 0, 1])),
    jnt_pos: Float64Array.from(joints.flatMap((joint) => joint.pivot ?? [0, 0, 0])),
    jnt_range: Float64Array.from(joints.flatMap((joint) => joint.modelRange ?? joint.range ?? [0, 0])),
    qpos0: Float64Array.from(qpos0),
    geom_type: Int32Array.from(geoms.map((geom) => geom.type)),
    geom_bodyid: Int32Array.from(geoms.map((geom) => geom.bodyId)),
    geom_pos: Float64Array.from(geoms.flatMap((geom) => geom.pos ?? [0, 0, 0])),
    geom_quat: Float64Array.from(geoms.flatMap((geom) => geom.quat ?? [1, 0, 0, 0])),
    geom_size: Float64Array.from(geoms.flatMap((geom) => geom.size ?? [0.1, 0.1, 0.1])),
    geom_rgba: Float32Array.from(geoms.flatMap((geom) => geom.rgba ?? [0.7, 0.7, 0.7, 1])),
    geom_contype: Int32Array.from(geoms.map((geom) => geom.contype ?? 1)),
    geom_conaffinity: Int32Array.from(geoms.map((geom) => geom.conaffinity ?? 1)),
    geom_group: Int32Array.from(geoms.map((geom) => geom.group ?? 0)),
    geom_dataid: Int32Array.from(geoms.map((geom) => geom.dataId ?? -1)),
    geom_matid: Int32Array.from(geoms.map(() => -1)),
    mat_rgba: new Float32Array(),
    mesh_vertadr: Int32Array.from(meshes.map((mesh) => mesh.vertAddress ?? 0)),
    mesh_vertnum: Int32Array.from(meshes.map((mesh) => mesh.vertices.length / 3)),
    mesh_faceadr: Int32Array.from(meshes.map((mesh) => mesh.faceAddress ?? 0)),
    mesh_facenum: Int32Array.from(meshes.map((mesh) => mesh.faces.length / 3)),
    mesh_vert: Float32Array.from(meshes.flatMap((mesh) => mesh.vertices)),
    mesh_face: Int32Array.from(meshes.flatMap((mesh) => mesh.faces)),
    mesh_scale: Float32Array.from(meshes.flatMap((mesh) => mesh.scale ?? [1, 1, 1])),
  };

  // Mirrors the fields and paths exposed by web/public/mujoco/main.js::describeModel.
  const structure = {
    links: bodies.map((body, id) => ({
      path: `body/${id}`,
      name: body.name,
      parentPath: id === 0 ? null : `body/${body.parentId}`,
      group: "Bodies",
      typeName: "Body",
    })),
    joints: joints.flatMap((joint, id) => {
      if (joint.type !== HINGE && joint.type !== SLIDE) return [];
      const body = bodies[joint.bodyId];
      const info = {
        path: `joint/${id}`,
        name: joint.name,
        parentPath: body.parentId === 0 ? "body/0" : `body/${body.parentId}`,
        body1Path: `body/${joint.bodyId}`,
        group: "Joints",
        typeName: "Joint",
        jointType: joint.type === HINGE ? "revolute" : "prismatic",
        initialValue: joint.qpos0?.[0] ?? 0,
        axis: joint.axis ?? [0, 0, 1],
        pivot: joint.pivot ?? [0, 0, 0],
      };
      if (joint.range) {
        info.lowerLimit = joint.range[0];
        info.upperLimit = joint.range[1];
      }
      return [info];
    }),
  };
  structure.hierarchy = structure.links;
  return { model, structure };
}

function parseOutput(result) {
  assert.equal(typeof result.urdf, "string");
  const document = new DOMParser().parseFromString(result.urdf, "application/xml");
  assert.equal(document.querySelector("parsererror"), null, result.urdf);
  return document;
}

test("exports the compiled MJCF converter through Node and browser APIs", () => {
  assert.equal(typeof lib.convertCompiledMJCFToURDF, "function");
  assert.equal(typeof browserLib.convertCompiledMJCFToURDF, "function");
});

test("converts generic compiled hinge and slide joints using describeModel paths", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [
      { name: "world", parentId: 0 },
      { name: "hinge_link", parentId: 0, mass: 1, inertia: [0.2, 0.3, 0.4] },
      { name: "slide_link", parentId: 0, mass: 1, inertia: [0.2, 0.3, 0.4] },
    ],
    joints: [
      { name: "hinge_joint", bodyId: 1, type: HINGE, axis: [0, 0, 1], range: [-1.2, 1.2] },
      { name: "slide_joint", bodyId: 2, type: SLIDE, axis: [1, 0, 0], range: [-0.4, 0.6], modelRange: [-9, 9] },
    ],
  });

  const result = browserLib.convertCompiledMJCFToURDF(model, structure);
  const document = parseOutput(result);
  const hinge = document.querySelector('joint[name="hinge_joint"]');
  const slide = document.querySelector('joint[name="slide_joint"]');
  assert.equal(hinge?.getAttribute("type"), "revolute");
  assert.equal(hinge?.querySelector("axis")?.getAttribute("xyz"), "0 0 1");
  assert.equal(hinge?.querySelector("limit")?.getAttribute("lower"), "-1.2");
  assert.equal(slide?.getAttribute("type"), "prismatic");
  assert.equal(slide?.querySelector("axis")?.getAttribute("xyz"), "1 0 0");
  assert.equal(slide?.querySelector("limit")?.getAttribute("upper"), "0.6");
  assert.deepEqual(result.jointNames, { "joint/0": "hinge_joint", "joint/1": "slide_joint" });
  assert.deepEqual(result.report, { warnings: [] });
});

test("chains multiple scalar joints on one body with distinct pivots and references", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [
      { name: "world", parentId: 0 },
      { name: "arm", parentId: 0, mass: 2, inertia: [1, 1, 1] },
      { name: "tool", parentId: 1 },
    ],
    joints: [
      { name: "shoulder", bodyId: 1, type: HINGE, axis: [0, 0, 1], pivot: [0.1, 0, 0], range: [-2, 2], qpos0: [0.25] },
      { name: "extension", bodyId: 1, type: SLIDE, axis: [1, 0, 0], pivot: [0.4, 0, 0], range: [0, 1], qpos0: [0.2] },
      { name: "wrist", bodyId: 1, type: HINGE, axis: [0, 1, 0], pivot: [0.7, 0, 0], range: [-1, 1], qpos0: [-0.5] },
    ],
    geoms: [{ type: 6, bodyId: 1 }],
  });

  const result = browserLib.convertCompiledMJCFToURDF(model, structure);
  const document = parseOutput(result);
  const joints = ["shoulder", "extension", "wrist"].map((name) => document.querySelector(`joint[name="${name}"]`));
  assert.deepEqual(joints.map((joint) => joint?.getAttribute("type")), ["revolute", "prismatic", "revolute"]);
  assert.deepEqual(joints.map((joint) => joint?.querySelector("axis")?.getAttribute("xyz")), ["0 0 1", "1 0 0", "0 1 0"]);
  assert.deepEqual(joints.map((joint) => joint?.querySelector("child")?.getAttribute("link")), ["arm_joint_0", "arm_joint_1", "arm"]);
  assert.deepEqual(joints.map((joint) => joint?.querySelector("origin")?.getAttribute("xyz")), ["0.1 0 0", "0.1 0 0", "0.3 0 0"]);
  assert.deepEqual(result.jointNames, { "joint/0": "shoulder", "joint/1": "extension", "joint/2": "wrist" });
  assert.ok(document.querySelector('link[name="arm"] visual'));
  assert.equal(document.querySelector('link[name="arm_joint_0"] visual'), null);
  assert.equal(document.querySelector('link[name="arm_joint_1"] visual'), null);
  assert.ok(document.querySelector('joint[type="fixed"] child[link="tool"]'));
});

test("preserves rotated body and pivot transforms in the child link frame", () => {
  const quarterTurn = Math.SQRT1_2;
  const { model, structure } = makeCompiledModel({
    bodies: [
      { name: "world", parentId: 0 },
      {
        name: "arm", parentId: 0, pos: [1, 0, 0], quat: [quarterTurn, 0, 0, quarterTurn],
        mass: 2, inertia: [1, 1, 1], ipos: [0.6, 0, 0],
      },
    ],
    joints: [{
      name: "shoulder", bodyId: 1, type: HINGE, axis: [0, 1, 0], pivot: [1, 0, 0],
      range: [-2, 2], qpos0: [0],
    }],
  });

  const result = browserLib.convertCompiledMJCFToURDF(model, structure);
  const document = parseOutput(result);
  const jointOrigin = document.querySelector('joint[name="shoulder"] origin');
  const inertialOrigin = document.querySelector('link[name="arm"] inertial origin');
  assert.deepEqual(jointOrigin?.getAttribute("xyz")?.split(" ").map(Number), [1, 1, 0]);
  const jointRpy = jointOrigin?.getAttribute("rpy")?.split(" ").map(Number);
  assert.ok(jointRpy?.every(Number.isFinite));
  assert.ok(Math.abs((jointRpy?.[2] ?? 0) - Math.PI / 2) < 1e-9);
  assert.deepEqual(inertialOrigin?.getAttribute("xyz")?.split(" ").map(Number), [-0.4, 0, 0]);
  assert.equal(result.report.warnings.some((warning) => /reference|qpos0|initial/i.test(warning)), false);
});

test("compensates a nonzero hinge reference in the joint origin", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [{ name: "world", parentId: 0 }, { name: "arm", parentId: 0, mass: 1, inertia: [1, 1, 1] }],
    joints: [{
      name: "shoulder", bodyId: 1, type: HINGE, axis: [0, 0, 1], pivot: [0, 0, 0],
      range: [-2, 2], qpos0: [Math.PI / 2],
    }],
  });
  const result = browserLib.convertCompiledMJCFToURDF(model, structure);
  const document = parseOutput(result);
  const origin = document.querySelector('joint[name="shoulder"] origin');
  const rpy = origin?.getAttribute("rpy")?.split(" ").map(Number);
  assert.ok(rpy?.every(Number.isFinite));
  assert.ok(Math.abs((rpy?.[2] ?? 0) + Math.PI / 2) < 1e-9);
});

test("keeps quaternion-to-RPY finite at the pitch singularity", () => {
  const half = Math.SQRT1_2;
  const { model, structure } = makeCompiledModel({
    bodies: [
      { name: "world", parentId: 0 },
      { name: "gimbal", parentId: 0, quat: [half, 0, half, 0] },
    ],
  });
  const document = parseOutput(browserLib.convertCompiledMJCFToURDF(model, structure));
  const rpy = document.querySelector('joint[type="fixed"] origin')?.getAttribute("rpy")?.split(" ").map(Number);
  assert.ok(rpy?.every(Number.isFinite));
  assert.ok(Math.abs((rpy?.[1] ?? 0) - Math.PI / 2) < 1e-9);
});

test("creates fixed joints for nested bodies without scalar joints", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [
      { name: "world", parentId: 0 },
      { name: "base", parentId: 0, pos: [0, 0, 1] },
      { name: "sensor_mount", parentId: 1, pos: [0.2, 0, 0] },
    ],
  });
  const document = parseOutput(browserLib.convertCompiledMJCFToURDF(model, structure));
  const fixed = Array.from(document.querySelectorAll('joint[type="fixed"]'));
  assert.ok(fixed.some((joint) => joint.querySelector("child")?.getAttribute("link") === "sensor_mount"));
  assert.ok(document.querySelector('link[name="world"]'));
  assert.ok(document.querySelector('link[name="base"]'));
});

test("converts a free joint to a floating URDF joint and excludes it from jointNames", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [
      { name: "world", parentId: 0 },
      { name: "floating", parentId: 0, mass: 1, inertia: [1, 1, 1] },
    ],
    joints: [{ name: "free_root", bodyId: 1, type: FREE, qpos0: [1, 2, 3, 1, 0, 0, 0] }],
  });
  const initial = parseOutput(browserLib.convertCompiledMJCFToURDF(model, structure));
  const filtered = parseOutput(browserLib.convertCompiledMJCFToURDF(model, { ...structure, joints: [], freeJointNames: { "joint/0": "base" } }));
  assert.equal(filtered.querySelector('joint[type="floating"]')?.getAttribute("name"), "base");
  const initialJoint = initial.querySelector('joint[type="floating"]');
  assert.deepEqual(initialJoint?.querySelector("origin")?.getAttribute("xyz"), "1 2 3");
  assert.deepEqual(initialJoint?.querySelector("origin")?.getAttribute("rpy"), "0 0 0");
  assert.deepEqual(browserLib.convertCompiledMJCFToURDF(model, structure).jointNames, {});

  const liveQpos = [4, 5, 6, Math.SQRT1_2, 0, 0, Math.SQRT1_2];
  const live = parseOutput(browserLib.convertCompiledMJCFToURDF(model, structure, liveQpos));
  const liveJoint = live.querySelector('joint[type="floating"]');
  assert.deepEqual(liveJoint?.querySelector("origin")?.getAttribute("xyz"), "4 5 6");
  assert.ok(Math.abs(Number(liveJoint?.querySelector("origin")?.getAttribute("rpy")?.split(" ")[2]) - Math.PI / 2) < 1e-9);
});

test("rejects malformed free joint qpos and malformed ball rotations", () => {
  const malformed = makeCompiledModel({
    bodies: [{ name: "world", parentId: 0 }, { name: "floating", parentId: 0 }],
    joints: [{ name: "free_root", bodyId: 1, type: FREE, qpos0: [0, 0, Number.NaN, 1, 0, 0, 0] }],
  });
  assert.throws(() => browserLib.convertCompiledMJCFToURDF(malformed.model, malformed.structure), /free|qpos|invalid/i);

  const ball = makeCompiledModel({
    bodies: [{ name: "world", parentId: 0 }, { name: "ball_link", parentId: 0 }],
    joints: [{ name: "ball_joint", bodyId: 1, type: 1 }],
  });
  for (const pose of [[0, 0, 0, 0], [1, NaN, 0, 0], [1, 0, 0]]) {
    assert.throws(() => browserLib.convertCompiledMJCFToURDF(ball.model, ball.structure, pose), /Invalid ball joint qpos/);
  }
});

test("exports compiled mesh geometry as an STL asset", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [{ name: "world", parentId: 0 }, { name: "mesh_link", parentId: 0, mass: 1, inertia: [1, 1, 1] }],
    geoms: [{ type: MESH, bodyId: 1, dataId: 0 }],
    meshes: [{
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      faces: [0, 1, 2],
    }],
  });

  const result = browserLib.convertCompiledMJCFToURDF(model, structure);
  const document = parseOutput(result);
  const filename = document.querySelector('link[name="mesh_link"] mesh')?.getAttribute("filename");
  assert.match(filename ?? "", /\.stl$/i);
  assert.equal(Object.hasOwn(result.meshAssets, filename), true);
  const bytes = result.meshAssets[filename];
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength >= 84);
  assert.equal(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true), 1);
});

test("ball axes share a pivot and retain the live orientation without stealing scalar names", () => {
  const { model, structure } = makeCompiledModel({
    bodies: [{ name: "world", parentId: 0 }, { name: "arm", parentId: 0 }, { name: "socket_pitch_link", parentId: 1 }],
    joints: [
      { name: "socket", type: BALL, bodyId: 1, pivot: [0.2, 0, 0] },
      { name: "socket_yaw", type: HINGE, bodyId: 2 },
    ],
    geoms: [{ type: 6, bodyId: 1 }],
  });
  structure.ballJointNames = { "joint/0": "socket" };
  const convert = pose => browserLib.convertCompiledMJCFToURDF(model, structure, pose);
  const result = convert([1, 1, 0, 0, 0.4]);
  const doc = parseOutput(result);
  // Initializing these offsets later would look like a new edit and discard pending Redo.
  const mapped = lib.remapJointPose({ "joint/1": 0.4 }, result.jointNames, {}, {
    entries: [{ joint: "joint/1", before: 0.4, after: 0.8 }], cursor: 0,
  });
  assert.deepEqual(mapped.jointValues, { socket_yaw: 0.4, socket_yaw_2: 0, socket_pitch: 0, socket_roll: 0 });
  assert.deepEqual(mapped.dragHistory, { entries: [{ joint: "socket_yaw", before: 0.4, after: 0.8 }], cursor: 0 });
  const axes = ["socket_yaw_2", "socket_pitch", "socket_roll"].map(name => doc.querySelector(`joint[name="${name}"]`));
  assert.deepEqual(axes.map(j => j.getAttribute("type")), Array(3).fill("continuous"));
  assert.deepEqual(axes.map(j => j.querySelector("axis").getAttribute("xyz")), ["0 0 1", "0 1 0", "1 0 0"]);
  assert.deepEqual(axes.map(j => j.querySelector("origin").getAttribute("xyz")), ["0.2 0 0", "0 0 0", "0 0 0"]);
  assert.equal(axes[1].querySelector("child").getAttribute("link"), "socket_pitch_link_2");
  assert.equal(axes[2].querySelector("child").getAttribute("link"), "arm");
  assert.ok(doc.querySelector('link[name="arm"] visual'));
  assert.match(result.report.warnings.join(" "), /cone limit/);
  const rpy = document => document.querySelector('joint[name="socket_yaw_2"] origin').getAttribute("rpy").split(" ").map(Number);
  assert.deepEqual(rpy(parseOutput(convert())), [0, 0, 0]);
  assert.deepEqual(rpy(doc), [1.570796326795, 0, 0]);
  assert.deepEqual(rpy(parseOutput(convert([1, 0, 1, 0, 0]))), [0, 1.570796326795, 0]);
});
