"""Paths and settings, loaded once at startup.

Every other module imports from here, so the .env file is read before anything
(like the Anthropic client) looks at the environment.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent  # the repository root
load_dotenv(ROOT / ".env.local")  # your API key lives here (never committed)
load_dotenv(ROOT / ".env")

MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5-5")
TEMPLATE_DIR = ROOT / "template"  # the starter app every new app copies
PROJECTS_DIR = ROOT / "projects"  # one folder + one .json file per app
