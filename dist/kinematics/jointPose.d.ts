export type JointPoseDefinition = {
    readonly id: string;
    readonly type: string;
    readonly lower?: number | null;
    readonly upper?: number | null;
    readonly initial?: number | null;
    readonly mimic?: {
        readonly joint: string;
        readonly multiplier?: number | null;
        readonly offset?: number | null;
    } | null;
};
type PoseValues = Readonly<Record<string, number | null | undefined>>;
export type JointDragHistory = {
    entries: {
        joint: string;
        before: number;
        after: number;
    }[];
    cursor: number;
};
export declare function clampJointValue(value: number, lower?: number | null, upper?: number | null, fallback?: number): number;
export declare function resolveJointPose(joints: readonly JointPoseDefinition[], values?: PoseValues, previous?: PoseValues): Record<string, number>;
/** Remap a native joint-path pose and drag history to URDF joint names. */
export declare function remapJointPose(values?: Readonly<Record<string, number>>, jointNames?: Readonly<Record<string, string>>, jointScales?: Readonly<Record<string, number>>, history?: JointDragHistory): {
    jointValues: Record<string, number>;
    dragHistory?: JointDragHistory;
};
export {};
