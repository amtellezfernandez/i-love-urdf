import { type MjcfGeometryModel } from "./mjcfGeometry";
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
    report: {
        warnings: string[];
    };
}
/** Convert compiled MJCF. Free bases use the supplied qpos as their floating origin.
 * Ball joints rotate relative to the captured orientation.
 * Scalar joints retain their qpos0 reference and use jointNames for pose and history. */
export declare function convertCompiledMJCFToURDF(model: CompiledMJCFModel, structure: CompiledMJCFStructure, qpos?: ArrayLike<number>): CompiledMJCFConversionResult;
