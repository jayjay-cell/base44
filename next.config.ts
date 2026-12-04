import type { NextConfig } from "next";

// Hide Next's dev-mode badge: it sits bottom-left, on top of the chat's attach button.
const config: NextConfig = { devIndicators: false };

export default config;
