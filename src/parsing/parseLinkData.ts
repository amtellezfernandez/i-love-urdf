/**
 * Parses all visual, collision, and inertial elements from a link
 */

import { getDirectChildrenByTag, parseURDF, validateURDFDocument } from "./urdfParser";

interface GeometryData {
  type: "box" | "sphere" | "cylinder" | "mesh" | null;
  params: Record<string, string>;
}

export interface OriginData {
  xyz: [number, number, number];
  rpy: [number, number, number];
}

export interface VisualData {
  origin: OriginData;
  geometry: GeometryData;
  materialName: string | null;
  materialColor: string | null; // hex color
  materialTexture: string | null;
}

export interface CollisionData {
  origin: OriginData;
  geometry: GeometryData;
}

export interface InertialData {
  mass: number;
  origin: OriginData;
  inertia: {
    ixx: number;
    ixy: number;
    ixz: number;
    iyy: number;
    iyz: number;
    izz: number;
  };
}

export interface LinkData {
  name: string;
  visuals: VisualData[];
  collisions: CollisionData[];
  inertial: InertialData | null;
}

function parseOrigin(element: Element): OriginData {
  const origin = element.querySelector("origin");
  if (!origin) {
    return { xyz: [0, 0, 0], rpy: [0, 0, 0] };
  }

  const xyzStr = origin.getAttribute("xyz") || "0 0 0";
  const rpyStr = origin.getAttribute("rpy") || "0 0 0";
  
  const xyz = xyzStr.split(" ").map(parseFloat).slice(0, 3) as [number, number, number];
  const rpy = rpyStr.split(" ").map(parseFloat).slice(0, 3) as [number, number, number];

  return {
    xyz: [xyz[0] || 0, xyz[1] || 0, xyz[2] || 0],
    rpy: [rpy[0] || 0, rpy[1] || 0, rpy[2] || 0],
  };
}

function parseGeometry(geometry: Element): GeometryData {
  const box = geometry.querySelector("box");
  if (box) {
    const size = box.getAttribute("size") || "1 1 1";
    return {
      type: "box",
      params: { size },
    };
  }

  const sphere = geometry.querySelector("sphere");
  if (sphere) {
    const radius = sphere.getAttribute("radius") || "1";
    return {
      type: "sphere",
      params: { radius },
    };
  }

  const cylinder = geometry.querySelector("cylinder");
  if (cylinder) {
    const radius = cylinder.getAttribute("radius") || "1";
    const length = cylinder.getAttribute("length") || "1";
    return {
      type: "cylinder",
      params: { radius, length },
    };
  }

  const mesh = geometry.querySelector("mesh");
  if (mesh) {
    const filename = mesh.getAttribute("filename") || "";
    const scale = mesh.getAttribute("scale") || "1 1 1";
    return {
      type: "mesh",
      params: { filename, scale },
    };
  }

  return { type: null, params: {} };
}

type VisualRgba = [number, number, number, number];

function readColor(material: Element): VisualRgba | null {
  const raw = material.querySelector("color")?.getAttribute("rgba")?.trim();
  if (!raw) return null;
  const values = raw.split(/\s+/).map(Number);
  if (values.length < 3 || values.length > 4 || values.some(value => !Number.isFinite(value))) return null;
  const [r, g, b, alpha = 1] = values.map(value => Math.min(1, Math.max(0, value)));
  return [r, g, b, alpha];
}

export function resolveVisualMaterial(visual: Element) {
  const materials = getDirectChildrenByTag(visual, "material");
  const robot = visual.ownerDocument.querySelector("robot");
  const definitions = robot ? getDirectChildrenByTag(robot, "material") : [];
  let name: string | null = null;
  let rgba: VisualRgba | null = null;
  let texture: string | null = null;
  for (const material of materials) {
    const reference = material.getAttribute("name")?.trim() || null;
    name ??= reference;
    const definition = reference && definitions.find(node => node.getAttribute("name")?.trim() === reference);
    rgba ??= readColor(material) ?? (definition ? readColor(definition) : null);
    texture ??= material.querySelector("texture")?.getAttribute("filename")?.trim()
      || (definition ? definition.querySelector("texture")?.getAttribute("filename")?.trim() : null)
      || null;
  }
  const color = rgba ? "#" + rgba.slice(0, 3).map(value =>
    Math.round(value * 255).toString(16).padStart(2, "0")
  ).join("") : null;
  return { name, color, rgba, texture };
}

function parseLinkDataFromElement(link: Element): LinkData | null {
  const linkName = link.getAttribute("name");
  if (!linkName) return null;

  // Parse visuals
  const visuals: VisualData[] = [];
  const visualElements = link.querySelectorAll("visual");
  visualElements.forEach((visual) => {
    const geometry = visual.querySelector("geometry");
    if (!geometry) return;

    const origin = parseOrigin(visual);
    const geometryData = parseGeometry(geometry);
    const material = resolveVisualMaterial(visual);

    visuals.push({
      origin,
      geometry: geometryData,
      materialName: material.name,
      materialColor: material.color,
      materialTexture: material.texture,
    });
  });

  // Parse collisions
  const collisions: CollisionData[] = [];
  const collisionElements = link.querySelectorAll("collision");
  collisionElements.forEach((collision) => {
    const geometry = collision.querySelector("geometry");
    if (!geometry) return;

    const origin = parseOrigin(collision);
    const geometryData = parseGeometry(geometry);

    collisions.push({
      origin,
      geometry: geometryData,
    });
  });

  // Parse inertial
  let inertial: InertialData | null = null;
  const inertialElement = link.querySelector("inertial");
  if (inertialElement) {
    const massElement = inertialElement.querySelector("mass");
    const mass = massElement ? parseFloat(massElement.getAttribute("value") || "0") : 0;

    const origin = parseOrigin(inertialElement);

    const inertiaElement = inertialElement.querySelector("inertia");
    let inertia = {
      ixx: 0, ixy: 0, ixz: 0,
      iyy: 0, iyz: 0, izz: 0,
    };
    if (inertiaElement) {
      inertia = {
        ixx: parseFloat(inertiaElement.getAttribute("ixx") || "0"),
        ixy: parseFloat(inertiaElement.getAttribute("ixy") || "0"),
        ixz: parseFloat(inertiaElement.getAttribute("ixz") || "0"),
        iyy: parseFloat(inertiaElement.getAttribute("iyy") || "0"),
        iyz: parseFloat(inertiaElement.getAttribute("iyz") || "0"),
        izz: parseFloat(inertiaElement.getAttribute("izz") || "0"),
      };
    }

    inertial = {
      mass,
      origin,
      inertia,
    };
  }

  return {
    name: linkName,
    visuals,
    collisions,
    inertial,
  };
}

export function parseLinkData(urdfContent: string, linkName: string): LinkData | null {
  const parsed = parseURDF(urdfContent);
  if (!parsed.isValid) {
    return null;
  }
  return parseLinkDataFromDocument(parsed.document, linkName);
}

export function parseLinkDataFromDocument(xmlDoc: Document, linkName: string): LinkData | null {
  try {
    const validation = validateURDFDocument(xmlDoc);
    if (!validation.robot) {
      return null;
    }

    const link =
      getDirectChildrenByTag(validation.robot, "link").find(
        (linkElement) => linkElement.getAttribute("name") === linkName
      ) ?? null;
    if (!link) {
      return null;
    }

    const data = parseLinkDataFromElement(link);
    if (!data) {
      return null;
    }
    return {
      ...data,
      name: linkName,
    };
  } catch {
    return null;
  }
}
