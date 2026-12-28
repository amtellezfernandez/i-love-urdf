"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clampJointValue = clampJointValue;
exports.resolveJointPose = resolveJointPose;
exports.remapJointPose = remapJointPose;
const TYPES = new Set(["revolute", "prismatic", "continuous", "fixed"]);
const ownFinite = (object, key) => {
    if (!object || !Object.prototype.hasOwnProperty.call(object, key))
        return;
    const value = object[key];
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};
function clampJointValue(value, lower, upper, fallback = 0) {
    let result = Number.isFinite(value) ? value : Number.isFinite(fallback) ? fallback : 0;
    let min = typeof lower === "number" && Number.isFinite(lower) ? lower : undefined;
    let max = typeof upper === "number" && Number.isFinite(upper) ? upper : undefined;
    if (min !== undefined && max !== undefined && min > max)
        [min, max] = [max, min];
    if (min !== undefined)
        result = Math.max(min, result);
    if (max !== undefined)
        result = Math.min(max, result);
    return result;
}
function resolveJointPose(joints, values = {}, previous = {}) {
    const byId = new Map();
    for (const joint of joints)
        if (joint && joint.id && TYPES.has(joint.type))
            byId.set(joint.id, joint);
    const result = new Map(), state = new Map(), stack = [];
    const normalize = (joint, value) => joint.type === "fixed" ? 0
        : joint.type === "continuous" ? (Number.isFinite(value) ? value : 0)
            : clampJointValue(value, joint.lower, joint.upper);
    const fallback = (joint) => ownFinite(joint, "initial") ?? 0;
    const resolve = (id) => {
        if (state.get(id) === 2)
            return result.get(id);
        if (state.get(id) === 1) {
            for (const cycleId of stack.slice(stack.lastIndexOf(id))) {
                const cycleJoint = byId.get(cycleId);
                result.set(cycleId, normalize(cycleJoint, fallback(cycleJoint)));
                state.set(cycleId, 2);
            }
            return result.get(id);
        }
        const joint = byId.get(id);
        state.set(id, 1);
        stack.push(id);
        const source = joint.mimic?.joint;
        let value;
        if (source && byId.has(source)) {
            const sourceValue = resolve(source);
            const multiplier = typeof joint.mimic?.multiplier === "number" && Number.isFinite(joint.mimic.multiplier) ? joint.mimic.multiplier : 1;
            const offset = typeof joint.mimic?.offset === "number" && Number.isFinite(joint.mimic.offset) ? joint.mimic.offset : 0;
            const derived = sourceValue * multiplier + offset;
            value = Number.isFinite(derived) ? derived : fallback(joint);
        }
        else
            value = ownFinite(values, id) ?? ownFinite(previous, id) ?? fallback(joint);
        if (state.get(id) !== 2) {
            result.set(id, normalize(joint, value));
            state.set(id, 2);
        }
        stack.pop();
        return result.get(id);
    };
    for (const id of byId.keys())
        resolve(id);
    return Object.fromEntries(result);
}
/** Remap a native joint-path pose and drag history to URDF joint names. */
function remapJointPose(values = {}, jointNames = {}, jointScales = {}, history) {
    const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
    const pose = isRecord(values) ? values : {};
    const names = isRecord(jointNames) ? jointNames : {};
    const scales = isRecord(jointScales) ? jointScales : {};
    const scaleFor = (path) => {
        return Object.prototype.hasOwnProperty.call(scales, path) ? ownFinite(scales, path) : 1;
    };
    const remapEntry = (path, value) => {
        if (typeof path !== "string" || typeof value !== "number" || !Number.isFinite(value))
            return;
        const joint = names[path];
        const scale = scaleFor(path);
        if (typeof joint !== "string" || !joint.trim() || scale === undefined)
            return;
        const scaled = value * scale;
        if (!Number.isFinite(scaled))
            return;
        return { joint, value: scaled };
    };
    const jointValues = {};
    for (const [path, joint] of Object.entries(names)) {
        const hasValue = Object.prototype.hasOwnProperty.call(pose, path);
        const value = hasValue ? ownFinite(pose, path) : 0;
        const mapped = typeof joint === "string" ? remapEntry(path, value) : undefined;
        if (mapped)
            Object.defineProperty(jointValues, mapped.joint, { value: mapped.value, enumerable: true, configurable: true, writable: true });
    }
    if (!isRecord(history)) {
        return { jointValues };
    }
    const historyEntries = history.entries;
    const historyCursor = history.cursor;
    if (!Array.isArray(historyEntries) || typeof historyCursor !== "number" || !Number.isInteger(historyCursor) ||
        historyCursor < 0 || historyCursor > historyEntries.length)
        return { jointValues };
    const entries = [];
    let cursor = 0;
    historyEntries.forEach((entry, index) => {
        if (!isRecord(entry))
            return;
        const mappedBefore = remapEntry(entry.joint, entry.before);
        const mappedAfter = remapEntry(entry.joint, entry.after);
        if (!mappedBefore || !mappedAfter || mappedBefore.joint !== mappedAfter.joint)
            return;
        entries.push({ joint: mappedBefore.joint, before: mappedBefore.value, after: mappedAfter.value });
        if (index < historyCursor)
            cursor++;
    });
    return { jointValues, dragHistory: { entries, cursor } };
}
