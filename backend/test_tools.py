"""Tests for the file tools: the guards that keep the agent inside its project."""
import pytest

from tools import ToolError, run_tool


@pytest.fixture
def root(tmp_path):
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "App.tsx").write_text("const a = 1;\nconst b = 2;\n")
    (tmp_path / "package.json").write_text("{}")
    (tmp_path / "node_modules" / "react").mkdir(parents=True)
    (tmp_path / "node_modules" / "react" / "index.js").write_text("")
    return tmp_path


def test_paths_cannot_escape_the_project(root):
    for path in ["../secret.txt", "src/../../secret.txt", str(root.parent / "x")]:
        with pytest.raises(ToolError, match="escapes"):
            run_tool(root, "read_file", {"path": path})


def test_writes_only_under_src(root):
    with pytest.raises(ToolError, match="only files under src/"):
        run_tool(root, "write_file", {"path": "package.json", "content": "{}"})
    with pytest.raises(ToolError, match="only files under src/"):
        run_tool(root, "write_file", {"path": "src", "content": "x"})
    run_tool(root, "write_file", {"path": "src/components/Nav.tsx", "content": "nav\r\n"})
    # Written byte-for-byte: no newline translation on Windows.
    assert (root / "src/components/Nav.tsx").read_bytes() == b"nav\r\n"


def test_edit_needs_exactly_one_match(root):
    with pytest.raises(ToolError, match="not found"):
        run_tool(root, "edit_file", {"path": "src/App.tsx", "old_string": "nope", "new_string": "x"})
    with pytest.raises(ToolError, match="matches 2 times"):
        run_tool(root, "edit_file", {"path": "src/App.tsx", "old_string": "const", "new_string": "let"})
    # The replacement is inserted literally, even if it looks like a regex pattern.
    run_tool(root, "edit_file", {"path": "src/App.tsx", "old_string": "a = 1", "new_string": "a = '$&\\1'"})
    assert "a = '$&\\1'" in (root / "src/App.tsx").read_text()


def test_list_skips_node_modules(root):
    files = run_tool(root, "list_files", {}).splitlines()
    assert files == ["package.json", "src/App.tsx"]


def test_bad_arguments_are_tool_errors(root):
    with pytest.raises(ToolError):
        run_tool(root, "write_file", {"path": "src/x.tsx"})  # no content
    with pytest.raises(ToolError):
        run_tool(root, "read_file", {"path": 42})
    with pytest.raises(ToolError, match="unknown tool"):
        run_tool(root, "delete_everything", {})
