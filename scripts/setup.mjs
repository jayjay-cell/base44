// One-time setup after `npm install`: install the starter app's packages (shared by
// every generated app) and create the Python environment for the API server.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { venvPython } from "./venv.mjs";

function run(cmd, args, opts = {}) {
  console.log(`> ${[cmd, ...args].join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// npm is a .cmd script on Windows, which only runs through a shell (given as one command string).
run("npm install", [], { cwd: "template", shell: true });

if (!existsSync(venvPython)) {
  // `python` on Windows, usually `python3` elsewhere. Needs Python 3.12+.
  const python = process.platform === "win32" ? "python" : "python3";
  run(python, ["-m", "venv", "backend/.venv"]);
}
run(venvPython, ["-m", "pip", "install", "--disable-pip-version-check", "-r", "backend/requirements.txt"]);

if (!existsSync(".env.local")) console.log("\nNext: copy .env.example to .env.local and add your ANTHROPIC_API_KEY.");
console.log("Setup done. Start with: npm run dev");
