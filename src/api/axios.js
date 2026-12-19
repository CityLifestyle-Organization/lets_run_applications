import axios from "axios";

// IMPORTANT: This must point to your LIVE backend URL, not localhost,
// because the built APK runs on a phone and cannot reach your dev machine.
// Set VITE_API_BASE_URL in a ".env" file before running "npm run build".
// If the build did not receive VITE_API_BASE_URL (.env is git-ignored, so CI
// builds may miss it), fall back to the live Lets Run backend.
const FALLBACK_API_URL = "https://run-api.citylifestyleindia.com/api";
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || FALLBACK_API_URL)
  .trim()
  .replace(/\/+$/, "");

export const API_HOST = API_BASE_URL.replace(/^https?:\/\//, "").split("/")[0];

if (import.meta.env.DEV && !import.meta.env.VITE_API_BASE_URL) {
  // eslint-disable-next-line no-console
  console.warn(
    "[api/axios] VITE_API_BASE_URL is not set. Create a .env file (see .env.example)."
  );
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLoginRequest = error.config?.url?.includes("/auth/login");

    // The backend also answers 401 for a WRONG / invalid QR code
    // ("Invalid or expired QR code."). That is not an expired login, so
    // do not log the staff member out - the scanner shows it as a wrong QR.
    const isQrCodeError =
      error.config?.url?.includes("/qr/") &&
      /qr/i.test(String(error.response?.data?.message || ""));

    if (error.response?.status === 401 && !isLoginRequest && !isQrCodeError) {
      // Session expired / invalid token -> force back to login.
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      window.location.href = "/login";
    }

    return Promise.reject(error);
  }
);

export default api;
