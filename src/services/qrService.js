import api from "../api/axios";

// Let's Run gate scanner. Every Let's Run pass is for exactly ONE person, so
// there is no guest count: one scan = one entry.
export const verifyQrApi = async (qrToken) => {
  const response = await api.post("/qr/verify", { qrToken });
  return response.data;
};

export const checkInQrApi = async (qrToken) => {
  const response = await api.post("/qr/check-in", { qrToken });
  return response.data;
};
