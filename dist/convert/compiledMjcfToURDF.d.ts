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
/** Convert a compiled MuJoCo model to URDF while retaining source paths for pose mapping. */
export declare function convertCompiledMJCFToURDF(model: CompiledMJCFModel, structure: CompiledMJCFStructure): CompiledMJCFConversionResult;
