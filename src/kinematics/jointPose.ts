export type JointPoseDefinition = {
  readonly id: string;
  readonly type: string;
  readonly lower?: number | null;
  readonly upper?: number | null;
  readonly initial?: number | null;
  readonly mimic?: { readonly joint: string; readonly multiplier?: number | null; readonly offset?: number | null } | null;
};
type PoseValues = Readonly<Record<string, number | null | undefined>>;
export type JointDragHistory = {
  entries: { joint: string; before: number; after: number }[];
  cursor: number;
};

type RemapRecord = Readonly<Record<string, unknown>>;
const TYPES = new Set(["revolute", "prismatic", "continuous", "fixed"]);
const ownFinite = (object: object | undefined, key: string): number | undefined => {
  if (!object || !Object.prototype.hasOwnProperty.call(object, key)) return;
  const value = (object as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

export function clampJointValue(value: number, lower?: number | null, upper?: number | null, fallback = 0): number {
  let result = Number.isFinite(value) ? value : Number.isFinite(fallback) ? fallback : 0;
  let min = typeof lower === "number" && Number.isFinite(lower) ? lower : undefined;
  let max = typeof upper === "number" && Number.isFinite(upper) ? upper : undefined;
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
  if (min !== undefined) result = Math.max(min, result);
  if (max !== undefined) result = Math.min(max, result);
  return result;
}

export function resolveJointPose(joints: readonly JointPoseDefinition[], values: PoseValues = {}, previous: PoseValues = {}): Record<string, number> {
  const byId = new Map<string, JointPoseDefinition>();
  for (const joint of joints) if (joint && joint.id && TYPES.has(joint.type)) byId.set(joint.id, joint);
  const result = new Map<string, number>(), state = new Map<string, number>(), stack: string[] = [];
  const normalize = (joint: JointPoseDefinition, value: number) => joint.type === "fixed" ? 0
    : joint.type === "continuous" ? (Number.isFinite(value) ? value : 0)
    : clampJointValue(value, joint.lower, joint.upper);
  const fallback = (joint: JointPoseDefinition) => ownFinite(joint, "initial") ?? 0;
  const resolve = (id: string): number => {
    if (state.get(id) === 2) return result.get(id)!;
    if (state.get(id) === 1) {
      for (const cycleId of stack.slice(stack.lastIndexOf(id))) {
        const cycleJoint = byId.get(cycleId)!;
        result.set(cycleId, normalize(cycleJoint, fallback(cycleJoint))); state.set(cycleId, 2);
      }
      return result.get(id)!;
    }
    const joint = byId.get(id)!; state.set(id, 1); stack.push(id);
    const source = joint.mimic?.joint;
    let value: number;
    if (source && byId.has(source)) {
      const sourceValue = resolve(source);
      const multiplier = typeof joint.mimic?.multiplier === "number" && Number.isFinite(joint.mimic.multiplier) ? joint.mimic.multiplier : 1;
      const offset = typeof joint.mimic?.offset === "number" && Number.isFinite(joint.mimic.offset) ? joint.mimic.offset : 0;
      const derived = sourceValue * multiplier + offset;
      value = Number.isFinite(derived) ? derived : fallback(joint);
    } else value = ownFinite(values, id) ?? ownFinite(previous, id) ?? fallback(joint);
    if (state.get(id) !== 2) { result.set(id, normalize(joint, value)); state.set(id, 2); }
    stack.pop(); return result.get(id)!;
  };
  for (const id of byId.keys()) resolve(id);
  return Object.fromEntries(result);
}

/** Remap a native joint-path pose and drag history to URDF joint names. */
export function remapJointPose(
  values: Readonly<Record<string, number>> = {},
  jointNames: Readonly<Record<string, string>> = {},
  jointScales: Readonly<Record<string, number>> = {},
  history?: JointDragHistory
): { jointValues: Record<string, number>; dragHistory?: JointDragHistory } {
  const isRecord = (value: unknown): value is RemapRecord =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const pose = isRecord(values) ? values : {};
  const names = isRecord(jointNames) ? jointNames : {};
  const scales = isRecord(jointScales) ? jointScales : {};
  const scaleFor = (path: string): number | undefined => {
    return Object.prototype.hasOwnProperty.call(scales, path) ? ownFinite(scales, path) : 1;
  };
  const remapEntry = (path: unknown, value: unknown): { joint: string; value: number } | undefined => {
    if (typeof path !== "string" || typeof value !== "number" || !Number.isFinite(value)) return;
    const joint = names[path];
    const scale = scaleFor(path);
    if (typeof joint !== "string" || !joint.trim() || scale === undefined) return;
    const scaled = value * scale;
    if (!Number.isFinite(scaled)) return;
    return { joint, value: scaled };
  };

  const jointValues: Record<string, number> = {};
  for (const [path, joint] of Object.entries(names)) {
    const hasValue = Object.prototype.hasOwnProperty.call(pose, path);
    const value = hasValue ? ownFinite(pose, path) : 0;
    const mapped = typeof joint === "string" ? remapEntry(path, value) : undefined;
    if (mapped) Object.defineProperty(jointValues, mapped.joint, { value: mapped.value, enumerable: true, configurable: true, writable: true });
  }

  if (!isRecord(history)) {
    return { jointValues };
  }
  const historyEntries = history.entries;
  const historyCursor = history.cursor;
  if (!Array.isArray(historyEntries) || typeof historyCursor !== "number" || !Number.isInteger(historyCursor) ||
      historyCursor < 0 || historyCursor > historyEntries.length) return { jointValues };
  const entries: JointDragHistory["entries"] = [];
  let cursor = 0;
  historyEntries.forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const mappedBefore = remapEntry(entry.joint, entry.before);
    const mappedAfter = remapEntry(entry.joint, entry.after);
    if (!mappedBefore || !mappedAfter || mappedBefore.joint !== mappedAfter.joint) return;
    entries.push({ joint: mappedBefore.joint, before: mappedBefore.value, after: mappedAfter.value });
    if (index < historyCursor) cursor++;
  });
  return { jointValues, dragHistory: { entries, cursor } };
}
