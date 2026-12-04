// `npm test`: run the Python backend's tests (tools and agent loop; no API calls).
import { spawnSync } from "node:child_process";
import { venvPython } from "./venv.mjs";

const r = spawnSync(venvPython, ["-m", "pytest", "backend", "-q"], { stdio: "inherit" });
process.exit(r.status ?? 1);
