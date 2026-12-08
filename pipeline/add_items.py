"""Adds things to the shopping list. Used by the "Add to Jarvis" Siri shortcut."""
import os
import sys

import datastore


def main():
    text = os.environ.get("ITEMS") or " ".join(sys.argv[1:])
    names = datastore.split_spoken(text)
    if not names:
        print("Nothing to add")
        return
    result = {}

    def change(data):
        result["added"] = datastore.add_items(data, names)

    datastore.update("shopping.json", change, f"Add {', '.join(names)}")
    print("Added:", ", ".join(result.get("added") or []) or "(already on the list)")


if __name__ == "__main__":
    main()
