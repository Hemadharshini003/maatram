export const ZONES = [
  {
    id: "ZONE_1",
    label: "Zone 1 — Chennai & nearby",
    districts: ["Chennai", "Tiruvallur", "Chengalpattu", "Kancheepuram"],
  },
  {
    id: "ZONE_2",
    label: "Zone 2 — West",
    districts: ["Coimbatore", "Tiruppur", "Erode", "Nilgiris", "Salem", "Namakkal", "Karur", "Dharmapuri", "Krishnagiri"],
  },
  {
    id: "ZONE_3",
    label: "Zone 3 — Central & North",
    districts: ["Tiruchirappalli", "Thanjavur", "Tiruvarur", "Nagapattinam", "Mayiladuthurai", "Cuddalore", "Ariyalur", "Perambalur", "Pudukkottai", "Viluppuram", "Kallakurichi", "Tiruvannamalai", "Vellore", "Ranipet", "Tirupathur"],
  },
  {
    id: "ZONE_4",
    label: "Zone 4 — South",
    districts: ["Madurai", "Dindigul", "Theni", "Sivagangai", "Ramanathapuram", "Virudhunagar", "Tenkasi", "Tirunelveli", "Kanniyakumari", "Thoothukudi"],
  },
];

const zoneByDistrict = new Map(
  ZONES.flatMap((zone) => zone.districts.map((district) => [district.toLowerCase(), zone])),
);

export function zoneForDistrict(district) {
  return zoneByDistrict.get(String(district || "").trim().toLowerCase()) || null;
}
