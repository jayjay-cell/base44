// `npm run dev`: start the Python API (port 8000) and the Next.js UI (port 3000) together.
// Ctrl+C reaches both directly (they share this terminal), so each shuts down cleanly;
// the API stops its apps' preview servers on the way out.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { venvPython } from "./venv.mjs";

if (!existsSync(venvPython)) {
  console.error("The Python environment is missing. Run `npm run setup` first.");
  process.exit(1);
}

const children = [
  spawn(venvPython, ["-m", "uvicorn", "main:app", "--app-dir", "backend", "--port", "8000"], { stdio: "inherit" }),
];

// Start the UI once the API answers, so the first page load never hits a missing API.
for (let i = 0; i < 120 && children[0].exitCode === null; i++) {
  if (await fetch("http://127.0.0.1:8000/api/projects").then(() => true, () => false)) break;
  await new Promise((r) => setTimeout(r, 500));
}
if (children[0].exitCode !== null) process.exit(children[0].exitCode); // the API failed to start
children.push(spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev"], { stdio: "inherit" }));

// Ctrl+C already went to the children; just wait for them to exit.
process.on("SIGINT", () => {});
// If one of them stops on its own (e.g. a crash), stop the other too.
for (const child of children) {
  child.on("exit", (code) => {
    for (const other of children) if (other.exitCode === null) other.kill();
    process.exitCode ||= code ?? 0;
  });
}
