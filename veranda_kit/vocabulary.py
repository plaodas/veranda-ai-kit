"""Character vocabulary extracted from the Veranda AI data tooling."""

import json

BOS, UNK = 0, 1


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class Vocabulary:
    def __init__(self, characters):
        if not characters or characters != sorted(set(characters)) or any(len(c) != 1 for c in characters):
            raise ValueError("Expected sorted, unique Unicode characters")
        self.characters = characters
        self.ids = {char: index for index, char in enumerate(characters, start=2)}

    @classmethod
    def from_text(cls, text):
        return cls(sorted(set(text)))

    def __len__(self):
        return len(self.characters) + 2

    def encode(self, text):
        return [self.ids.get(char, UNK) for char in text]

    def decode(self, ids):
        if any(index < 2 or index >= len(self) for index in ids):
            raise ValueError("Expected IDs of ordinary characters")
        return "".join(self.characters[index - 2] for index in ids)

    def save(self, path):
        write_json(path, {"reserved": {"BOS": BOS, "UNK": UNK}, "characters": self.characters})

    @classmethod
    def load(cls, path):
        data = json.loads(path.read_text(encoding="utf-8"))
        if data["reserved"] != {"BOS": BOS, "UNK": UNK}:
            raise ValueError("Unexpected reserved token IDs")
        return cls(data["characters"])
