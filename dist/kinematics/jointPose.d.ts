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
export declare function clampJointValue(value: number, lower?: number | null, upper?: number | null, fallback?: number): number;
export declare function resolveJointPose(joints: readonly JointPoseDefinition[], values?: PoseValues, previous?: PoseValues): Record<string, number>;
export {};
