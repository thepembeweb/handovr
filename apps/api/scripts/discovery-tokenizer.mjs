import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// tiktoken may download a vocabulary on cache miss. These diagnostics only
// use a locally cached vocabulary and report unavailable counts otherwise.
export function countLocalTokens(texts) {
  const tokenize = [
    "import json, sys, tiktoken, tiktoken.load",
    "def no_download(path):",
    "    raise RuntimeError('Local tokenizer vocabulary unavailable')",
    "tiktoken.load.read_file = no_download",
    "enc = tiktoken.get_encoding('o200k_base')",
    "print(json.dumps({'version': tiktoken.__version__, 'counts': [len(enc.encode_ordinary(text)) for text in json.load(sys.stdin)]}))",
  ].join("\n");
  const python = spawnSync("python", ["-X", "utf8", "-c", tokenize], {
    input: JSON.stringify(texts),
    encoding: "utf8",
    timeout: 5000,
  });
  if (python.status !== 0) return null;
  const tokens = JSON.parse(python.stdout);
  assert.equal(tokens.counts.length, texts.length);
  return tokens;
}
