// Tests for the tool layer. Run with `npm test` (Node's built-in runner, no extra deps).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runTool, ToolError } from "./tools.ts";

function tempProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "builder-test-"));
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "App.tsx"), "a\nb\na\n");
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  return root;
}

test("rejects paths that escape the project", () => {
  const root = tempProject();
  assert.throws(() => runTool(root, "read_file", { path: "../outside.txt" }), ToolError);
  assert.throws(() => runTool(root, "read_file", { path: path.resolve(root, "..", "x") }), ToolError);
  assert.throws(() => runTool(root, "write_file", { path: "src/../../x.ts", content: "" }), ToolError);
});

test("only allows writes under src/", () => {
  const root = tempProject();
  assert.throws(() => runTool(root, "write_file", { path: "package.json", content: "" }), /under src/);
  runTool(root, "write_file", { path: "src/components/Hero.tsx", content: "hi" });
  assert.equal(fs.readFileSync(path.join(root, "src/components/Hero.tsx"), "utf8"), "hi");
});

test("edit_file requires exactly one match", () => {
  const root = tempProject();
  assert.throws(() => runTool(root, "edit_file", { path: "src/App.tsx", old_string: "zzz", new_string: "" }), /not found/);
  assert.throws(() => runTool(root, "edit_file", { path: "src/App.tsx", old_string: "a", new_string: "" }), /2 times/);
  runTool(root, "edit_file", { path: "src/App.tsx", old_string: "b", new_string: "$&c" });
  assert.equal(fs.readFileSync(path.join(root, "src/App.tsx"), "utf8"), "a\n$&c\na\n");
});

test("list_files skips node_modules", () => {
  const root = tempProject();
  fs.mkdirSync(path.join(root, "node_modules", "x"), { recursive: true });
  fs.writeFileSync(path.join(root, "node_modules", "x", "i.js"), "");
  assert.deepEqual(runTool(root, "list_files", {}).split("\n").sort(), ["package.json", "src/App.tsx"]);
});
