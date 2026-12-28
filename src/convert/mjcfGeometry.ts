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

const GEOM_SPHERE = 2;
const GEOM_CAPSULE = 3;
const GEOM_ELLIPSOID = 4;
const GEOM_CYLINDER = 5;
const GEOM_BOX = 6;
const GEOM_MESH = 7;
const STL_HEADER_BYTES = 80;
const STL_RECORD_BYTES = 50;

const numberAt = (array: NumericArray, index: number, fallback = 0): number => {
  const value = array[index];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

const formatNumber = (value: number): string => {
  if (!Number.isFinite(value) || Object.is(value, -0)) return "0";
  return String(value);
};

const formatVector = (values: readonly number[]): string => values.map(formatNumber).join(" ");

const readVector = (array: NumericArray, offset: number, length: number): number[] =>
  Array.from({ length }, (_, index) => numberAt(array, offset + index));

/** Convert MuJoCo's normalized [w, x, y, z] quaternion to URDF RPY radians. */
export function quatToRpy(q: number[]): number[] {
  if (q.length < 4 || !q.slice(0, 4).every(Number.isFinite)) return [0, 0, 0];
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  if (norm < 1e-12) return [0, 0, 0];
  const [w, x, y, z] = q.slice(0, 4).map((value) => value / norm);
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  const sinPitch = Math.max(-1, Math.min(1, 2 * (w * y - z * x)));
  const pitch = Math.atan2(sinPitch, Math.sqrt(Math.max(0, 1 - sinPitch * sinPitch)));
  const cosPitch = 1 - 2 * (x * x + y * y);
  if (Math.abs(cosPitch) < 1e-8) {
    // At +/-90 degrees roll and yaw are coupled. Choosing yaw=0 preserves the
    // represented rotation and avoids unstable independent atan2 results.
    const singularRoll = 2 * Math.atan2(x, w);
    return [Math.atan2(Math.sin(singularRoll), Math.cos(singularRoll)), Math.sign(sinPitch) * Math.PI / 2, 0];
  }
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return [roll, pitch, yaw];
}

function encodeBinaryStl(triangles: Float32Array): Uint8Array {
  const faceCount = triangles.length / 9;
  const buffer = new ArrayBuffer(STL_HEADER_BYTES + 4 + faceCount * STL_RECORD_BYTES);
  const bytes = new Uint8Array(buffer);
  bytes.fill(0x20, 0, STL_HEADER_BYTES);
  const view = new DataView(buffer);
  view.setUint32(STL_HEADER_BYTES, faceCount, true);
  let offset = STL_HEADER_BYTES + 4;

  for (let index = 0; index < triangles.length; index += 9) {
    const ax = triangles[index];
    const ay = triangles[index + 1];
    const az = triangles[index + 2];
    const ux = triangles[index + 3] - ax;
    const uy = triangles[index + 4] - ay;
    const uz = triangles[index + 5] - az;
    const vx = triangles[index + 6] - ax;
    const vy = triangles[index + 7] - ay;
    const vz = triangles[index + 8] - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length > 1e-12) {
      nx /= length;
      ny /= length;
      nz /= length;
    } else {
      nx = 0;
      ny = 0;
      nz = 0;
    }
    for (const component of [nx, ny, nz]) {
      view.setFloat32(offset, component, true);
      offset += 4;
    }
    for (let vertex = 0; vertex < 9; vertex += 1) {
      view.setFloat32(offset, triangles[index + vertex], true);
      offset += 4;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }
  return bytes;
}

function meshAsset(
  model: MjcfGeometryModel,
  meshId: number,
  meshAssets: Record<string, Uint8Array>,
  warnings: string[],
): string | null {
  if (!Number.isInteger(meshId) || meshId < 0 || meshId >= model.nmesh) {
    warnings.push(`Skipped mesh geom with invalid compiled mesh id ${meshId}.`);
    return null;
  }
  const assetPath = `meshes/mjcf_mesh_${meshId}.stl`;
  if (meshAssets[assetPath]) return assetPath;

  const vertexStart = numberAt(model.mesh_vertadr, meshId, -1);
  const vertexCount = numberAt(model.mesh_vertnum, meshId, -1);
  const faceStart = numberAt(model.mesh_faceadr, meshId, -1);
  const faceCount = numberAt(model.mesh_facenum, meshId, -1);
  if (
    !Number.isInteger(vertexStart) || vertexStart < 0 ||
    !Number.isInteger(vertexCount) || vertexCount <= 0 ||
    !Number.isInteger(faceStart) || faceStart < 0 ||
    !Number.isInteger(faceCount) || faceCount <= 0
  ) {
    warnings.push(`Skipped compiled mesh ${meshId} with invalid vertex or face ranges.`);
    return null;
  }

  const triangles = new Float32Array(faceCount * 9);
  for (let face = 0; face < faceCount; face += 1) {
    for (let corner = 0; corner < 3; corner += 1) {
      const localVertex = numberAt(model.mesh_face, (faceStart + face) * 3 + corner, -1);
      if (!Number.isInteger(localVertex) || localVertex < 0 || localVertex >= vertexCount) {
        warnings.push(`Skipped compiled mesh ${meshId} with an invalid face index.`);
        return null;
      }
      const source = (vertexStart + localVertex) * 3;
      const target = face * 9 + corner * 3;
      for (let axis = 0; axis < 3; axis += 1) {
        const value = numberAt(model.mesh_vert, source + axis, Number.NaN);
        if (!Number.isFinite(value)) {
          warnings.push(`Skipped compiled mesh ${meshId} with a non-finite vertex.`);
          return null;
        }
        triangles[target + axis] = value;
      }
    }
  }
  meshAssets[assetPath] = encodeBinaryStl(triangles);
  return assetPath;
}

function rotateByQuaternion(vector: readonly number[], quaternion: readonly number[]): number[] {
  const [x, y, z] = vector;
  const [w, qx, qy, qz] = quaternion;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + w * tx + qy * tz - qz * ty, y + w * ty + qz * tx - qx * tz, z + w * tz + qx * ty - qy * tx];
}

function rgbaForGeom(model: MjcfGeometryModel, geomId: number): number[] {
  const materialId = numberAt(model.geom_matid, geomId, -1);
  const source = materialId >= 0 && materialId < model.nmat
    ? readVector(model.mat_rgba, materialId * 4, 4)
    : readVector(model.geom_rgba, geomId * 4, 4);
  return source.map((value) => Math.max(0, Math.min(1, value)));
}

function meshVisualKey(meshId: number, position: readonly number[], quaternion: readonly number[]): string {
  const norm = Math.hypot(...quaternion);
  let normalized = norm > 1e-12 ? quaternion.map((value) => value / norm) : [1, 0, 0, 0];
  if (normalized[0] < 0) normalized = normalized.map((value) => -value);
  const rounded = (values: readonly number[]) => values.map((value) => Number(value.toPrecision(8)));
  return JSON.stringify([meshId, ...rounded(position), ...rounded(normalized)]);
}

function elementXml(
  kind: "visual" | "collision",
  origin: readonly number[],
  rpy: readonly number[],
  geometry: string,
  rgba?: readonly number[],
  materialName?: string,
): string {
  const material = kind === "visual" && rgba && materialName
    ? `\n    <material name="${materialName}"><color rgba="${formatVector(rgba)}" /></material>`
    : "";
  return `  <${kind}>\n    <origin xyz="${formatVector(origin)}" rpy="${formatVector(rpy)}" />\n    <geometry>${geometry}</geometry>${material}\n  </${kind}>`;
}

/** Emit pivot-shifted URDF visuals/collisions for one compiled MuJoCo body. */
export function mjcfGeometry(
  model: MjcfGeometryModel,
  bodyId: number,
  pivot: number[],
  meshAssets: Record<string, Uint8Array>,
  warnings: string[],
): string {
  if (!Number.isInteger(bodyId) || bodyId < 0) {
    warnings.push(`Skipped geometry for invalid body id ${bodyId}.`);
    return "";
  }
  const bodyPivot = [0, 1, 2].map((axis) => Number.isFinite(pivot[axis]) ? pivot[axis] : 0);
  const elements: string[] = [];
  const visibleMeshInstances = new Set<string>();

  for (let geomId = 0; geomId < model.ngeom; geomId += 1) {
    if (numberAt(model.geom_bodyid, geomId, -1) !== bodyId) continue;
    const geomType = numberAt(model.geom_type, geomId, -1);
    const group = numberAt(model.geom_group, geomId, 0);
    const visible = group < 3;
    // Contact behavior is independent of viewer visibility and group number.
    const collidable =
      numberAt(model.geom_contype ?? [], geomId, 1) !== 0 ||
      numberAt(model.geom_conaffinity ?? [], geomId, 1) !== 0;
    if (!visible && !collidable) continue;
    const origin = readVector(model.geom_pos, geomId * 3, 3).map((value, axis) => value - bodyPivot[axis]);
    const quaternion = readVector(model.geom_quat, geomId * 4, 4);
    const rpy = quatToRpy(quaternion);
    const size = readVector(model.geom_size, geomId * 3, 3);
    const rgba = visible ? rgbaForGeom(model, geomId) : undefined;
    const material = rgba ? `mjcf_geom_${geomId}` : undefined;
    const parts: Array<{ origin: number[]; geometry: string }> = [];
    let meshId: number | null = null;

    if (geomType === GEOM_MESH) {
      meshId = numberAt(model.geom_dataid, geomId, -1);
      const asset = meshAsset(model, meshId, meshAssets, warnings);
      if (asset) parts.push({ origin, geometry: `<mesh filename="${asset}" />` });
    } else if (geomType === GEOM_SPHERE && size[0] > 0) {
      parts.push({ origin, geometry: `<sphere radius="${formatNumber(size[0])}" />` });
    } else if (geomType === GEOM_CYLINDER && size[0] > 0 && size[1] > 0) {
      parts.push({ origin, geometry: `<cylinder radius="${formatNumber(size[0])}" length="${formatNumber(size[1] * 2)}" />` });
    } else if (geomType === GEOM_BOX && size.every((value) => value > 0)) {
      parts.push({ origin, geometry: `<box size="${formatVector(size.map((value) => value * 2))}" />` });
    } else if (geomType === GEOM_CAPSULE && size[0] > 0 && size[1] >= 0) {
      const halfLength = size[1];
      const offsets = halfLength === 0 ? [[0, 0, 0]] : [[0, 0, 0], [0, 0, halfLength], [0, 0, -halfLength]];
      for (let index = 0; index < offsets.length; index += 1) {
        const offset = index === 0 ? [0, 0, 0] : rotateByQuaternion(offsets[index], quaternion);
        const partOrigin = origin.map((value, axis) => value + offset[axis]);
        const shape = halfLength > 0 && index === 0
          ? `<cylinder radius="${formatNumber(size[0])}" length="${formatNumber(halfLength * 2)}" />`
          : `<sphere radius="${formatNumber(size[0])}" />`;
        parts.push({ origin: partOrigin, geometry: shape });
      }
    } else if (geomType === GEOM_ELLIPSOID) {
      warnings.push(`Skipped ellipsoid geom ${geomId}; URDF has no native ellipsoid geometry.`);
    } else if (geomType === 0 || geomType === 1) {
      warnings.push(`Skipped plane or height-field geom ${geomId}; it has no finite URDF geometry.`);
    } else {
      warnings.push(`Skipped unsupported compiled MuJoCo geom type ${geomType} at geom ${geomId}.`);
    }

    let emitVisual = visible;
    if (visible && meshId !== null && parts.length > 0) {
      const key = meshVisualKey(meshId, readVector(model.geom_pos, geomId * 3, 3), quaternion);
      if (visibleMeshInstances.has(key)) emitVisual = false;
      else visibleMeshInstances.add(key);
    }
    for (const part of parts) {
      if (emitVisual) elements.push(elementXml("visual", part.origin, rpy, part.geometry, rgba, material));
      if (collidable) elements.push(elementXml("collision", part.origin, rpy, part.geometry));
    }
  }
  return elements.join("\n");
}
