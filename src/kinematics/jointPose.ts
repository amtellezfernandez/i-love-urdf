export type JointPoseDefinition = {
  readonly id: string;
  readonly type: string;
  readonly lower?: number | null;
  readonly upper?: number | null;
  readonly initial?: number | null;
  readonly mimic?: { readonly joint: string; readonly multiplier?: number | null; readonly offset?: number | null } | null;
};
type PoseValues = Readonly<Record<string, number | null | undefined>>;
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
