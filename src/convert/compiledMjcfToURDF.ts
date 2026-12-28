import { mjcfGeometry, quatToRpy, type MjcfGeometryModel } from "./mjcfGeometry";
import { sanitizeUrdfName } from "../utils/urdfNames";

export interface CompiledMJCFModel extends MjcfGeometryModel {
  nbody: number;
  njnt: number;
  body_parentid: ArrayLike<number>;
  body_pos: ArrayLike<number>;
  body_quat: ArrayLike<number>;
  body_mass: ArrayLike<number>;
  body_inertia: ArrayLike<number>;
  body_ipos: ArrayLike<number>;
  body_iquat: ArrayLike<number>;
  jnt_type: ArrayLike<number>;
  jnt_bodyid: ArrayLike<number>;
  jnt_qposadr: ArrayLike<number>;
  jnt_axis: ArrayLike<number>;
  jnt_pos: ArrayLike<number>;
  qpos0: ArrayLike<number>;
}

export interface CompiledMJCFLink {
  path: string;
  name: string;
}

export interface CompiledMJCFJoint {
  path: string;
  name: string;
  lowerLimit?: number;
  upperLimit?: number;
  axis?: readonly number[];
  pivot?: readonly number[];
  initialValue?: number;
  velocity?: number;
  effort?: number;
}

export interface CompiledMJCFStructure {
  /** Free-joint names retained for pose conversion; excluded from scalar joint controls. */
  freeJointNames?: Readonly<Record<string, string>>;
  ballJointNames?: Readonly<Record<string, string>>;
  links: readonly CompiledMJCFLink[];
  joints: readonly CompiledMJCFJoint[];
}

export interface CompiledMJCFConversionResult {
  urdf: string;
  jointNames: Record<string, string>;
  meshAssets: Record<string, Uint8Array>;
  report: { warnings: string[] };
}

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

const MJCF_FREE = 0;
const MJCF_BALL = 1;
const MJCF_SLIDE = 2;
const MJCF_HINGE = 3;

const finiteAt = (values: ArrayLike<number>, index: number): number | undefined => {
  const value = values[index];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

const readVec3 = (values: ArrayLike<number>, offset: number): Vec3 | undefined => {
  const x = finiteAt(values, offset);
  const y = finiteAt(values, offset + 1);
  const z = finiteAt(values, offset + 2);
  return x === undefined || y === undefined || z === undefined ? undefined : [x, y, z];
};

const readQuat = (values: ArrayLike<number>, offset: number): Quat | undefined => {
  const w = finiteAt(values, offset);
  const xyz = readVec3(values, offset + 1);
  if (w === undefined || !xyz) return;
  const length = Math.hypot(w, ...xyz);
  return length > 0 && Number.isFinite(length) ? [w, ...xyz].map(v => v / length) as Quat : undefined;
};

const rotateByQuat = ([x, y, z]: Vec3, [w, qx, qy, qz]: Quat): Vec3 => {
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + w * tx + qy * tz - qz * ty, y + w * ty + qz * tx - qx * tz, z + w * tz + qx * ty - qy * tx];
};

const multiplyQuats = ([aw, ax, ay, az]: Quat, [bw, bx, by, bz]: Quat): Quat => [
  aw * bw - ax * bx - ay * by - az * bz,
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
];

const axisAngleQuat = (axis: Vec3, angle: number): Quat => {
  const half = angle / 2;
  const sine = Math.sin(half);
  return [Math.cos(half), axis[0] * sine, axis[1] * sine, axis[2] * sine];
};

const subtract = (left: Vec3, right: Vec3): Vec3 => [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
const add = (left: Vec3, right: Vec3): Vec3 => [left[0] + right[0], left[1] + right[1], left[2] + right[2]];

const formatNumber = (value: number): string => {
  if (!Number.isFinite(value)) throw new Error("Compiled MJCF conversion encountered a non-finite number.");
  return value.toFixed(12).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
};

const formatVec3 = (value: Vec3): string => value.map(formatNumber).join(" ");

const parsePathId = (path: unknown, kind: "body" | "joint"): number | undefined => {
  if (typeof path !== "string") return;
  const match = new RegExp(`^${kind}/(\\d+)$`).exec(path);
  if (!match) return;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : undefined;
};

// Every name interpolated in the XML goes through the URDF identifier allowlist.
const uniqueName = (raw: string, fallback: string, used: Set<string>): string => {
  const base = sanitizeUrdfName(raw) || fallback;
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base}_${suffix}`;
  used.add(name);
  return name;
};

function structureById<T extends { path: string }>(items: readonly T[], kind: "body" | "joint"): Map<number, T> {
  const result = new Map<number, T>();
  for (const item of items) {
    const id = parsePathId(item.path, kind);
    if (id === undefined) continue;
    if (result.has(id)) throw new Error(`Compiled MJCF structure contains duplicate ${kind} id ${id}.`);
    result.set(id, item);
  }
  return result;
}

function inertiaXml(model: CompiledMJCFModel, bodyId: number, pivot: Vec3, linkName: string, warnings: string[]): string {
  const mass = finiteAt(model.body_mass, bodyId);
  const diagonal = readVec3(model.body_inertia, bodyId * 3);
  const inertialPosition = readVec3(model.body_ipos, bodyId * 3);
  const inertialQuat = readQuat(model.body_iquat, bodyId * 4);
  if (mass === undefined || diagonal === undefined || inertialPosition === undefined || !inertialQuat) {
    warnings.push(`Omitted invalid inertial data for link "${linkName}".`);
    return "";
  }
  if (mass <= 0) return "";
  if (diagonal.some((value) => value < 0) || diagonal.every((value) => value === 0)) {
    warnings.push(`Omitted invalid inertial data for link "${linkName}".`);
    return "";
  }
  const position = subtract(inertialPosition, pivot);
  const rpy = quatToRpy(inertialQuat);
  if (rpy.length !== 3 || !rpy.every(Number.isFinite)) {
    warnings.push(`Omitted invalid inertial orientation for link "${linkName}".`);
    return "";
  }
  const ixx = diagonal[0], iyy = diagonal[1], izz = diagonal[2];
  return `<inertial><origin xyz="${formatVec3(position)}" rpy="${formatVec3([rpy[0], rpy[1], rpy[2]])}"/><mass value="${formatNumber(mass)}"/><inertia ixx="${formatNumber(ixx)}" ixy="0" ixz="0" iyy="${formatNumber(iyy)}" iyz="0" izz="${formatNumber(izz)}"/></inertial>`;
}

function structureJointValue(
  item: CompiledMJCFJoint | undefined,
  model: CompiledMJCFModel,
  jointId: number,
  key: "axis" | "pivot"
): Vec3 | undefined {
  const supplied = item?.[key];
  if (supplied?.length === 3 && supplied.every((value) => Number.isFinite(value))) return [supplied[0], supplied[1], supplied[2]];
  return readVec3(key === "axis" ? model.jnt_axis : model.jnt_pos, jointId * 3);
}

function jointXml(name: string, type: string, parent: string, child: string, xyz: Vec3, quat: Quat, details = ""): string {
  const rpy = quatToRpy(quat).map(formatNumber).join(" ");
  return `<joint name="${name}" type="${type}"><parent link="${parent}"/><child link="${child}"/><origin xyz="${formatVec3(xyz)}" rpy="${rpy}"/>${details}</joint>`;
}

/** Convert compiled MJCF. Free bases use the supplied qpos as their floating origin.
 * Ball joints rotate relative to the captured orientation.
 * Scalar joints retain their qpos0 reference and use jointNames for pose and history. */
export function convertCompiledMJCFToURDF(
  model: CompiledMJCFModel,
  structure: CompiledMJCFStructure,
  qpos: ArrayLike<number> = model.qpos0
): CompiledMJCFConversionResult {
  if (!Number.isSafeInteger(model.nbody) || model.nbody < 1 || !Number.isSafeInteger(model.njnt) || model.njnt < 0) {
    throw new Error("Compiled MJCF model has invalid body or joint counts.");
  }
  if (!structure || !Array.isArray(structure.links) || !Array.isArray(structure.joints)) {
    throw new Error("Compiled MJCF conversion requires link and joint structure arrays.");
  }
  const linkStructure = structureById(structure.links, "body");
  const jointStructure = structureById(structure.joints, "joint");
  const usedLinkNames = new Set<string>();
  const usedJointNames = new Set<string>();
  const linkNames = new Map<number, string>();
  const pivots = new Map<number, Vec3>();
  const names: string[] = [];
  const bodyJoints = new Map<number, number[]>();
  const warnings: string[] = [];
  const meshAssets: Record<string, Uint8Array> = {};
  const jointNames: Record<string, string> = {};

  for (let bodyId = 0; bodyId < model.nbody; bodyId++) {
    const item = linkStructure.get(bodyId);
    linkNames.set(bodyId, uniqueName(item?.name ?? (bodyId === 0 ? "world" : `body_${bodyId}`), `body_${bodyId}`, usedLinkNames));
    const parentId = finiteAt(model.body_parentid, bodyId);
    if (bodyId > 0 && (parentId === undefined || parentId < 0 || parentId >= model.nbody || parentId === bodyId)) {
      throw new Error(`Compiled MJCF body ${bodyId} has an invalid parent id.`);
    }
  }

  for (let jointId = 0; jointId < model.njnt; jointId++) {
    const type = finiteAt(model.jnt_type, jointId);
    if (type !== MJCF_FREE && type !== MJCF_BALL && type !== MJCF_HINGE && type !== MJCF_SLIDE) {
      throw new Error(`Compiled MJCF joint ${jointStructure.get(jointId)?.name ?? jointId} has unsupported type ${type ?? "unknown"}; only free, ball, hinge and slide joints are supported.`);
    }
    const bodyId = finiteAt(model.jnt_bodyid, jointId);
    if (bodyId === undefined || bodyId <= 0 || bodyId >= model.nbody) {
      throw new Error(`Compiled MJCF joint ${jointStructure.get(jointId)?.name ?? jointId} is not attached to a non-world body.`);
    }
    const ids = bodyJoints.get(bodyId) ?? [];
    ids.push(jointId);
    bodyJoints.set(bodyId, ids);
    const path = jointStructure.get(jointId)?.path ?? `joint/${jointId}`;
    const sourceName = jointStructure.get(jointId)?.name ?? structure.freeJointNames?.[path] ?? structure.ballJointNames?.[path] ?? `joint_${jointId}`;
    names.push(uniqueName(sourceName, `joint_${jointId}`, usedJointNames));
    if (type === MJCF_FREE) continue;
    if (type !== MJCF_BALL) jointNames[path] = names[jointId];
    const pivot = structureJointValue(jointStructure.get(jointId), model, jointId, "pivot");
    if (!pivot) throw new Error(`Compiled MJCF joint ${sourceName} has an invalid pivot.`);
    pivots.set(jointId, pivot);
  }

  // Only the last link carries the body geometry, inertia and child attachments.
  const zero: Vec3 = [0, 0, 0];
  const bodyPivot = (id: number) => {
    const ids = bodyJoints.get(id);
    return ids ? pivots.get(ids[ids.length - 1]) ?? zero : zero;
  };
  const links: string[] = [];
  for (let bodyId = 0; bodyId < model.nbody; bodyId++) {
    const pivot = bodyPivot(bodyId);
    const linkName = linkNames.get(bodyId)!;
    const inertial = inertiaXml(model, bodyId, pivot, linkName, warnings);
    const geometry = mjcfGeometry(model, bodyId, pivot, meshAssets, warnings);
    links.push(`<link name="${linkName}">${inertial}${geometry}</link>`);
  }

  const joints: string[] = [];
  for (let bodyId = 1; bodyId < model.nbody; bodyId++) {
    const parentId = finiteAt(model.body_parentid, bodyId)!;
    const ids = bodyJoints.get(bodyId) ?? [];
    const bodyName = linkNames.get(bodyId)!;
    let parent = linkNames.get(parentId)!;
    let parentPivot = bodyPivot(parentId);
    let bodyPosition = readVec3(model.body_pos, bodyId * 3);
    let bodyQuat = readQuat(model.body_quat, bodyId * 4);
    if (!bodyPosition || !bodyQuat) throw new Error(`Compiled MJCF body ${bodyId} has an invalid transform.`);
    if (!ids.length) {
      const fixed = uniqueName(`fixed_${parent}_${bodyName}`, `fixed_${bodyId}`, usedJointNames);
      joints.push(jointXml(fixed, "fixed", parent, bodyName, subtract(bodyPosition, parentPivot), bodyQuat));
      continue;
    }

    // MuJoCo applies the body transform once, then each axis in the preceding moving frame.
    for (const jointId of ids) {
      const item = jointStructure.get(jointId);
      const type = model.jnt_type[jointId];
      const jointName = names[jointId];
      if (type === MJCF_FREE) {
        const address = model.jnt_qposadr[jointId];
        if (parentId !== 0 || ids.length !== 1 || !Number.isInteger(address) || address < 0)
          throw new Error(`Free joint ${jointName} must be the sole joint on a world child with a valid qpos address.`);
        const position = readVec3(qpos, address);
        const rotation = readQuat(qpos, address + 3);
        if (!position || !rotation) throw new Error(`Invalid free joint qpos for ${jointName}: expected xyz and a nonzero wxyz quaternion.`);
        joints.push(jointXml(jointName, "floating", parent, bodyName, position, rotation));
        continue;
      }

      const childPivot = pivots.get(jointId)!;
      const last = jointId === ids[ids.length - 1];
      const child = last ? bodyName : uniqueName(`${bodyName}_joint_${jointId}`, `link_${jointId}`, usedLinkNames);
      if (!last) links.push(`<link name="${child}"/>`);
      if (type === MJCF_BALL) {
        const address = model.jnt_qposadr[jointId];
        const rotation = Number.isInteger(address) && address >= 0 && readQuat(qpos, address);
        if (!rotation) throw new Error(`Invalid ball joint qpos for ${jointName}: expected a nonzero wxyz quaternion.`);
        // Rotate at the pivot, then expose local offsets from the captured pose.
        const origin = subtract(add(bodyPosition, rotateByQuat(childPivot, bodyQuat)), parentPivot);
        const orientation = multiplyQuats(bodyQuat, rotation);
        for (const [suffix, axis] of [["yaw", "0 0 1"], ["pitch", "0 1 0"], ["roll", "1 0 0"]]) {
          const name = uniqueName(`${jointName}_${suffix}`, suffix, usedJointNames);
          const next = suffix === "roll" ? child : uniqueName(`${name}_link`, suffix, usedLinkNames);
          if (next !== child) links.push(`<link name="${next}"/>`);
          joints.push(jointXml(name, "continuous", parent, next, suffix === "yaw" ? origin : zero,
            suffix === "yaw" ? orientation : [1, 0, 0, 0], `<axis xyz="${axis}"/>`));
          parent = next;
        }
        warnings.push(`Ball joint "${jointName}" uses three local rotations from the captured pose. URDF cannot enforce a spherical cone limit.`);
        parentPivot = childPivot;
        bodyPosition = zero;
        bodyQuat = [1, 0, 0, 0];
        continue;
      }
      const axis = structureJointValue(item, model, jointId, "axis");
      if (!axis || Math.hypot(...axis) < 1e-12) throw new Error(`Compiled MJCF joint ${item?.name ?? jointId} has an invalid axis.`);
      const axisLength = Math.hypot(...axis);
      const normalizedAxis = axis.map((value) => value / axisLength) as Vec3;
      const qposAddress = finiteAt(model.jnt_qposadr, jointId);
      const qpos0 = qposAddress === undefined ? undefined : finiteAt(model.qpos0, qposAddress);
      const initialValue = qpos0 ?? (typeof item?.initialValue === "number" && Number.isFinite(item.initialValue) ? item.initialValue : 0);
      if (qpos0 === undefined && item?.initialValue === undefined) warnings.push(`Joint "${jointName}" has no finite qpos0; using zero reference.`);
      if (Math.abs(initialValue) > 1e-12) warnings.push(`Applied qpos0 reference compensation for joint "${jointName}".`);
      const bodyQuatAtZero: Quat = type === MJCF_HINGE
        ? multiplyQuats(bodyQuat, axisAngleQuat(normalizedAxis, -initialValue))
        : bodyQuat;
      const pivotAtZero = type === MJCF_SLIDE
        ? subtract(childPivot, normalizedAxis.map((value) => value * initialValue) as Vec3)
        : childPivot;
      const jointOrigin = subtract(add(bodyPosition, rotateByQuat(pivotAtZero, bodyQuat)), parentPivot);
      const lower = item?.lowerLimit;
      const upper = item?.upperLimit;
      const hasAnyLimit = lower !== undefined || upper !== undefined;
      const validLimits = typeof lower === "number" && Number.isFinite(lower) &&
        typeof upper === "number" && Number.isFinite(upper) && lower <= upper;
      if (hasAnyLimit && !validLimits) warnings.push(`Omitted invalid limits for joint "${jointName}".`);
      const jointType = type === MJCF_SLIDE ? "prismatic" : validLimits ? "revolute" : "continuous";
      const limitFields = validLimits ? [
        `lower="${formatNumber(lower)}"`,
        `upper="${formatNumber(upper)}"`,
      ] : [];
      const effort = typeof item?.effort === "number" && Number.isFinite(item.effort) && item.effort > 0 ? item.effort : 0;
      const velocity = typeof item?.velocity === "number" && Number.isFinite(item.velocity) && item.velocity > 0 ? item.velocity : 0;
      limitFields.push(`effort="${formatNumber(effort)}"`, `velocity="${formatNumber(velocity)}"`);
      const limit = `<limit ${limitFields.join(" ")}/>`;
      joints.push(jointXml(jointName, jointType, parent, child, jointOrigin, bodyQuatAtZero,
        `<axis xyz="${formatVec3(normalizedAxis)}"/>${limit}`));
      parent = child;
      parentPivot = childPivot;
      bodyPosition = zero;
      bodyQuat = [1, 0, 0, 0];
    }
  }

  const rootName = linkNames.get(0) ?? "world";
  const robotName = uniqueName(`${rootName}_robot`, "mjcf_robot", new Set());
  const urdf = `<?xml version="1.0" encoding="UTF-8"?>\n<robot name="${robotName}">\n${links.map((xml) => `  ${xml}`).join("\n")}\n${joints.map((xml) => `  ${xml}`).join("\n")}\n</robot>`;
  return { urdf, jointNames, meshAssets, report: { warnings } };
}
