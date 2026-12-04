"""Tests for app storage: shared packages, and switching older apps over to them."""
import projects


def make_template(tmp_path, monkeypatch):
    template = tmp_path / "template"
    (template / "node_modules" / "vite").mkdir(parents=True)
    (template / "package.json").write_text('{"name": "site"}')
    (template / "vite.config.ts").write_text('export default { cacheDir: ".vite" }')
    monkeypatch.setattr(projects, "TEMPLATE_DIR", template)
    monkeypatch.setattr(projects, "SHARED_MODULES", template / "node_modules")
    return template


def old_app(tmp_path, package_json='{"name": "site"}'):
    app = tmp_path / "projects" / "abcd1234"
    (app / "node_modules" / "vite").mkdir(parents=True)
    (app / "package.json").write_text(package_json)
    (app / "vite.config.ts").write_text("export default {}")
    return projects.Project("abcd1234", app, {"files": {}})


def test_old_app_switches_to_shared_packages(tmp_path, monkeypatch):
    template = make_template(tmp_path, monkeypatch)
    p = old_app(tmp_path)
    projects._use_shared_packages(p)
    modules = p.dir / "node_modules"
    assert projects._is_link(modules) and modules.resolve() == (template / "node_modules").resolve()
    assert "cacheDir" in (p.dir / "vite.config.ts").read_text()  # Vite's cache stays out of the shared folder
    assert not (p.dir / ".node_modules-old").exists()
    projects._unlink_dir(modules)
    assert (template / "node_modules" / "vite").is_dir()  # removing the link never touches the packages


def test_app_with_other_packages_keeps_its_own(tmp_path, monkeypatch):
    make_template(tmp_path, monkeypatch)
    p = old_app(tmp_path, package_json='{"name": "site", "dependencies": {"x": "1"}}')
    projects._use_shared_packages(p)
    assert not projects._is_link(p.dir / "node_modules")
