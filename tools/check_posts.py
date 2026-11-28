#!/usr/bin/env python3
"""Check that every post follows the blog's Top-Down writing rules (see CLAUDE.md)."""
import pathlib
import re
import sys

MAX_TITLE = 45
ROOT = pathlib.Path(__file__).resolve().parent.parent
POSTS = sorted((ROOT / "_posts").glob("*.md"))


def front_matter(text):
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not m:
        return None, text
    fields = {}
    for line in m.group(1).splitlines():
        km = re.match(r"^([A-Za-z_]+):\s*(.*)$", line)
        if km:
            fields[km.group(1)] = km.group(2).strip().strip('"').strip("'")
    return fields, text[m.end():]


def check(path):
    errors = []
    fields, body = front_matter(path.read_text(encoding="utf-8"))
    if fields is None:
        return ["front matter가 없습니다"]

    title = fields.get("title", "")
    if not title:
        errors.append("title이 없습니다")
    elif len(title) > MAX_TITLE:
        errors.append(f"제목이 {len(title)}자입니다. {MAX_TITLE}자 이하로 줄이세요: {title}")
    for key in ("date", "categories", "description"):
        if not fields.get(key):
            errors.append(f"front matter에 {key}가 없습니다")

    lines = [l for l in body.strip().splitlines()]
    block = []
    for line in lines:
        if line.startswith(">") or line.startswith("{:"):
            block.append(line)
        else:
            break
    if not block or "요약" not in block[0]:
        errors.append("본문 첫 블록이 '핵심 요약' 박스가 아닙니다 (> **핵심 요약** ... {: .prompt-info })")
    elif not block[-1].startswith("{: .prompt-info"):
        errors.append("핵심 요약 박스 끝에 {: .prompt-info }가 없습니다")
    return errors


def main():
    failed = False
    for path in POSTS:
        errors = check(path)
        if errors:
            failed = True
            print(f"✗ {path.name}")
            for e in errors:
                print(f"    - {e}")
        else:
            print(f"✓ {path.name}")
    if failed:
        print("\nTop-Down 규칙을 지키지 않은 글이 있습니다. CLAUDE.md를 참고하세요.")
        sys.exit(1)


if __name__ == "__main__":
    main()
