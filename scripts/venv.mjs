// Where the Python environment's interpreter lives (the folder layout differs on Windows).
export const venvPython =
  process.platform === "win32" ? "backend/.venv/Scripts/python.exe" : "backend/.venv/bin/python";
