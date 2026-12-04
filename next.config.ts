import type { NextConfig } from "next";

// The API is the Python server in backend/. Proxying /api/* to it keeps the
// browser on one origin, so the UI needs no API URL and no CORS setup.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

const config: NextConfig = {
  // Hide Next's dev-mode badge: it sits bottom-left, on top of the chat's attach button.
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default config;
