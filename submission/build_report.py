"""report.md -> report.html; headless Chrome then prints PoliteCollector_Report.pdf. Run from submission/."""
import re
from pathlib import Path
import markdown

src = Path("report.md").read_text()
src = re.sub(r"^---\n.*?\n---\n", "", src, count=1, flags=re.S)  # drop front matter
html = markdown.markdown(src, extensions=["tables", "fenced_code", "md_in_html"])
css = Path("report.css").read_text()
Path("report.html").write_text(
    f'<!doctype html><html><head><meta charset="utf-8"><title>The Polite Collector</title>'
    f"<style>@page {{ size: A4; margin: 16mm 15mm; }} {css}</style></head><body>{html}</body></html>"
)
