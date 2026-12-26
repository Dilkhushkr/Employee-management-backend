import { Types } from "mongoose";
import Site from "../models/Site";

export type Location = { lat: number; lng: number; accuracy?: number; isMock?: boolean };

// GPS readings worse than this (meters) are rejected when geofence is on
export const MAX_GPS_ACCURACY = 100;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// reads { lat, lng, accuracy?, isMock? } from the request body
// returns: the location, null if none was sent, or an error message
export const readLocation = (body: any): Location | null | string => {
  const { lat, lng, accuracy, isMock } = body ?? {};
  if (lat === undefined && lng === undefined) return null;
  if (!isNum(lat) || lat < -90 || lat > 90) return "lat must be a number between -90 and 90";
  if (!isNum(lng) || lng < -180 || lng > 180) return "lng must be a number between -180 and 180";
  if (accuracy !== undefined && (!isNum(accuracy) || accuracy < 0)) return "accuracy must be a positive number (meters)";
  if (isMock !== undefined && typeof isMock !== "boolean") return "isMock must be true or false";
  return { lat, lng, ...(accuracy !== undefined && { accuracy }), ...(isMock !== undefined && { isMock }) };
};

// finds the employee's nearest ACTIVE assigned site and the distance to it (meters)
export const nearestSite = async (companyId: string, siteIds: Types.ObjectId[], loc: Location) => {
  const [result] = await Site.aggregate([
    {
      // $geoNear must be the first stage — it uses the 2dsphere index and sorts nearest first
      $geoNear: {
        near: { type: "Point", coordinates: [loc.lng, loc.lat] }, // lng first!
        distanceField: "distance", // meters, because spherical: true
        spherical: true,
        query: { _id: { $in: siteIds }, companyId: new Types.ObjectId(companyId), isActive: true },
      },
    },
    { $limit: 1 },
    { $project: { name: 1, radius: 1, distance: 1 } },
  ]);
  return result as { _id: Types.ObjectId; name: string; radius: number; distance: number } | undefined;
};

// straight-line distance in meters between two points (haversine formula)
export const distanceMeters = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371000; // Earth radius, meters
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
