type NumericArray = ArrayLike<number>;
/** Numeric fields exposed by a compiled MuJoCo model, including WASM typed arrays. */
export type MjcfGeometryModel = {
    ngeom: number;
    nmesh: number;
    nmat: number;
    geom_bodyid: NumericArray;
    geom_group: NumericArray;
    geom_type: NumericArray;
    geom_dataid: NumericArray;
    geom_pos: NumericArray;
    geom_quat: NumericArray;
    geom_size: NumericArray;
    geom_rgba: NumericArray;
    geom_matid: NumericArray;
    geom_contype?: NumericArray;
    geom_conaffinity?: NumericArray;
    mesh_vertadr: NumericArray;
    mesh_vertnum: NumericArray;
    mesh_faceadr: NumericArray;
    mesh_facenum: NumericArray;
    mesh_vert: NumericArray;
    mesh_face: NumericArray;
    mat_rgba: NumericArray;
};
/** Convert MuJoCo's normalized [w, x, y, z] quaternion to URDF RPY radians. */
export declare function quatToRpy(q: number[]): number[];
/** Emit pivot-shifted URDF visuals/collisions for one compiled MuJoCo body. */
export declare function mjcfGeometry(model: MjcfGeometryModel, bodyId: number, pivot: number[], meshAssets: Record<string, Uint8Array>, warnings: string[]): string;
export {};
