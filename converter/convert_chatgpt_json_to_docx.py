import json
import sys
from pathlib import Path

from docx import Document


def load_export_json(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def safe_title(index: int, title: str | None) -> str:
    cleaned = (title or "").strip()
    if not cleaned:
        cleaned = "Untitled Conversation"
    return f"{index}. {cleaned}"


def add_messages(document: Document, messages: list[dict]) -> None:
    if not messages:
        document.add_paragraph("No messages found.")
        return

    for message in messages:
        role = (message.get("role") or "unknown").upper()
        text = message.get("text") or message.get("content") or ""
        paragraph = document.add_paragraph()
        role_run = paragraph.add_run(f"{role}: ")
        role_run.bold = True
        paragraph.add_run(text)


def convert_json_to_docx(input_path: Path, output_path: Path) -> None:
    payload = load_export_json(input_path)
    conversations = payload.get("conversations") or []

    document = Document()
    document.add_heading("ChatGPT Export", level=1)

    for index, conversation in enumerate(conversations, start=1):
        title = conversation.get("title")
        document.add_heading(safe_title(index, title), level=2)
        messages = conversation.get("messages") or []
        add_messages(document, messages)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    document.save(output_path)


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(
            "Usage: python convert_chatgpt_json_to_docx.py <input.json> <output.docx>"
        )

    input_path = Path(sys.argv[1]).expanduser().resolve()
    output_path = Path(sys.argv[2]).expanduser().resolve()

    if not input_path.exists():
        raise SystemExit(f"Input JSON not found: {input_path}")

    convert_json_to_docx(input_path, output_path)


if __name__ == "__main__":
    main()
